-- 058: bloqueio suave de escrita por entitlement. Fixtures com rollback:
-- loja com teste vencido além da tolerância, cancelada, fundadora, em
-- teste e em tolerancia. Escrita operacional pausa com
-- BILLING_WRITE_PAUSED; leitura, cancelar sem outra mudança e salvar
-- aparência sem mudar horários continuam.
-- Rodar manualmente contra banco local descartável com migrações 001-058.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- Retrato completo do mês corrente para fechar pela RPC: a migração
-- 081 confere linhas, totais e históricos, então o fechamento deste
-- teste monta o retrato a partir dos registros da fixture (um
-- profissional por loja) em vez de enviar só quatro totais.
create function pg_temp.closing_snapshot(p_shop uuid, p_name text) returns jsonb
language sql stable as $$
  with period as (
    select to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM') as month
  ),
  records as (
    select count(*) as services, coalesce(sum(service_value), 0) as base,
           coalesce(sum(commission_value), 0) as commission
    from public.financial_records, period
    where barbershop_id = p_shop
      and to_char(completed_at at time zone 'America/Sao_Paulo', 'YYYY-MM') = period.month
  ),
  advances as (
    select coalesce(sum(amount), 0) as vales,
           coalesce(jsonb_agg(jsonb_build_object(
             'barberName', barber_name, 'value', amount,
             'description', description,
             'timestamp', floor(extract(epoch from occurred_at) * 1000)::bigint)
             order by occurred_at, id), '[]'::jsonb) as history
    from public.barber_advances, period
    where barbershop_id = p_shop and status = 'active'
      and to_char(occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM') = period.month
  ),
  payments as (
    select coalesce(sum(amount_paid) filter (where status = 'paid'), 0) as paid,
           coalesce(jsonb_agg(jsonb_build_object(
             'barberName', barber_name, 'amountPaid', amount_paid,
             'paymentMethod', case payment_method
               when 'pix' then 'Pix' when 'cash' then 'Dinheiro'
               when 'bank_transfer' then 'Transferência'
               when 'card' then 'Cartão' else 'Outro' end,
             'paidAt', to_char(paid_at at time zone 'UTC',
                       'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"'),
             'status', status, 'note', note)
             order by paid_at, id), '[]'::jsonb) as history
    from public.commission_payments, period
    where barbershop_id = p_shop and period_month = period.month
  )
  select jsonb_build_object(
    'periodMonth', period.month,
    'rows', jsonb_build_array(jsonb_build_object(
      'professional', p_name, 'services', records.services,
      'base', records.base, 'commission', records.commission,
      'vales', advances.vales,
      'balance', records.commission - advances.vales,
      'paid', payments.paid,
      'pending', greatest(records.commission - advances.vales - payments.paid, 0))),
    'totals', jsonb_build_object(
      'services', records.services, 'base', records.base,
      'commission', records.commission, 'vales', advances.vales,
      'balance', records.commission - advances.vales,
      'paid', payments.paid,
      'pending', greatest(records.commission - advances.vales - payments.paid, 0)),
    'paymentsHistory', payments.history,
    'valesHistory', advances.history)
  from period, records, advances, payments
$$;
grant execute on function pg_temp.closing_snapshot(uuid, text) to authenticated;

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select id,name,slug,'UTC',30,jsonb_object_agg(d,jsonb_build_object('active',true,'open','09:00','close','18:00'))
from (values
  ('eeee0058-0000-4000-8000-000000000001'::uuid,'T58 blocked','t58-blocked'),
  ('eeee0058-0000-4000-8000-000000000002'::uuid,'T58 canceled','t58-canceled'),
  ('eeee0058-0000-4000-8000-000000000003'::uuid,'T58 founding','t58-founding'),
  ('eeee0058-0000-4000-8000-000000000004'::uuid,'T58 trial','t58-trial'),
  ('eeee0058-0000-4000-8000-000000000005'::uuid,'T58 grace','t58-grace')
) shops(id,name,slug)
cross join unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) d
group by id,name,slug;

insert into public.barbers(id,name,barbershop_id,active) values ('eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000001',true);
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate,active)
  values ('eeee0058-0000-4000-8000-000000000021','Corte','eeee0058-0000-4000-8000-000000000001',50,30,50,true);
insert into auth.users(id,aud,role,email) values ('eeee0058-0000-4000-8000-000000000031','authenticated','authenticated','t58-owner-1@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values ('eeee0058-0000-4000-8000-000000000031','owner',true,'eeee0058-0000-4000-8000-000000000001',null)
  on conflict (id) do update set role='owner',active=true,barbershop_id='eeee0058-0000-4000-8000-000000000001',barber_id=null;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000041','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T09:00Z','2030-01-07T09:30Z','scheduled');
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000051','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T10:00Z','2030-01-07T10:30Z','cancelled');

insert into public.barbers(id,name,barbershop_id,active) values ('eeee0058-0000-4000-8000-000000000012','Barber 2','eeee0058-0000-4000-8000-000000000002',true);
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate,active)
  values ('eeee0058-0000-4000-8000-000000000022','Corte','eeee0058-0000-4000-8000-000000000002',50,30,50,true);
insert into auth.users(id,aud,role,email) values ('eeee0058-0000-4000-8000-000000000032','authenticated','authenticated','t58-owner-2@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values ('eeee0058-0000-4000-8000-000000000032','owner',true,'eeee0058-0000-4000-8000-000000000002',null)
  on conflict (id) do update set role='owner',active=true,barbershop_id='eeee0058-0000-4000-8000-000000000002',barber_id=null;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000042','eeee0058-0000-4000-8000-000000000002','eeee0058-0000-4000-8000-000000000012','Barber 2','eeee0058-0000-4000-8000-000000000022','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T09:00Z','2030-01-07T09:30Z','scheduled');
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000052','eeee0058-0000-4000-8000-000000000002','eeee0058-0000-4000-8000-000000000012','Barber 2','eeee0058-0000-4000-8000-000000000022','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T10:00Z','2030-01-07T10:30Z','cancelled');

insert into public.barbers(id,name,barbershop_id,active) values ('eeee0058-0000-4000-8000-000000000013','Barber 3','eeee0058-0000-4000-8000-000000000003',true);
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate,active)
  values ('eeee0058-0000-4000-8000-000000000023','Corte','eeee0058-0000-4000-8000-000000000003',50,30,50,true);
insert into auth.users(id,aud,role,email) values ('eeee0058-0000-4000-8000-000000000033','authenticated','authenticated','t58-owner-3@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values ('eeee0058-0000-4000-8000-000000000033','owner',true,'eeee0058-0000-4000-8000-000000000003',null)
  on conflict (id) do update set role='owner',active=true,barbershop_id='eeee0058-0000-4000-8000-000000000003',barber_id=null;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000043','eeee0058-0000-4000-8000-000000000003','eeee0058-0000-4000-8000-000000000013','Barber 3','eeee0058-0000-4000-8000-000000000023','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T09:00Z','2030-01-07T09:30Z','scheduled');
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000053','eeee0058-0000-4000-8000-000000000003','eeee0058-0000-4000-8000-000000000013','Barber 3','eeee0058-0000-4000-8000-000000000023','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T10:00Z','2030-01-07T10:30Z','cancelled');

insert into public.barbers(id,name,barbershop_id,active) values ('eeee0058-0000-4000-8000-000000000014','Barber 4','eeee0058-0000-4000-8000-000000000004',true);
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate,active)
  values ('eeee0058-0000-4000-8000-000000000024','Corte','eeee0058-0000-4000-8000-000000000004',50,30,50,true);
insert into auth.users(id,aud,role,email) values ('eeee0058-0000-4000-8000-000000000034','authenticated','authenticated','t58-owner-4@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values ('eeee0058-0000-4000-8000-000000000034','owner',true,'eeee0058-0000-4000-8000-000000000004',null)
  on conflict (id) do update set role='owner',active=true,barbershop_id='eeee0058-0000-4000-8000-000000000004',barber_id=null;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000044','eeee0058-0000-4000-8000-000000000004','eeee0058-0000-4000-8000-000000000014','Barber 4','eeee0058-0000-4000-8000-000000000024','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T09:00Z','2030-01-07T09:30Z','scheduled');
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000054','eeee0058-0000-4000-8000-000000000004','eeee0058-0000-4000-8000-000000000014','Barber 4','eeee0058-0000-4000-8000-000000000024','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T10:00Z','2030-01-07T10:30Z','cancelled');

insert into public.barbers(id,name,barbershop_id,active) values ('eeee0058-0000-4000-8000-000000000015','Barber 5','eeee0058-0000-4000-8000-000000000005',true);
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate,active)
  values ('eeee0058-0000-4000-8000-000000000025','Corte','eeee0058-0000-4000-8000-000000000005',50,30,50,true);
insert into auth.users(id,aud,role,email) values ('eeee0058-0000-4000-8000-000000000035','authenticated','authenticated','t58-owner-5@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values ('eeee0058-0000-4000-8000-000000000035','owner',true,'eeee0058-0000-4000-8000-000000000005',null)
  on conflict (id) do update set role='owner',active=true,barbershop_id='eeee0058-0000-4000-8000-000000000005',barber_id=null;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000045','eeee0058-0000-4000-8000-000000000005','eeee0058-0000-4000-8000-000000000015','Barber 5','eeee0058-0000-4000-8000-000000000025','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T09:00Z','2030-01-07T09:30Z','scheduled');
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000055','eeee0058-0000-4000-8000-000000000005','eeee0058-0000-4000-8000-000000000015','Barber 5','eeee0058-0000-4000-8000-000000000025','Corte',50,50,'Cliente Teste','81999999999','2030-01-07T10:00Z','2030-01-07T10:30Z','cancelled');

insert into public.tenant_subscriptions(barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
  values ('eeee0058-0000-4000-8000-000000000001','essencial','trialing',now()-interval '24 days',now()-interval '10 days');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,canceled_at)
  values ('eeee0058-0000-4000-8000-000000000002','essencial','canceled',now()-interval '1 day');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
  values ('eeee0058-0000-4000-8000-000000000003','founding_partner','active');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
  values ('eeee0058-0000-4000-8000-000000000004','essencial','trialing',now()-interval '1 day',now()+interval '13 days');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,current_period_started_at,current_period_ends_at,payment_method)
  values ('eeee0058-0000-4000-8000-000000000005','essencial','active',now()-interval '31 days',now()-interval '1 day','pix');
-- Agendamentos passados para concluir (concluir futuro é recusado desde a 066).
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
select ('eeee0058-0000-4000-8000-00000000008'||n)::uuid, ('eeee0058-0000-4000-8000-00000000000'||n)::uuid,
  ('eeee0058-0000-4000-8000-00000000001'||n)::uuid,'Barber '||n,
  ('eeee0058-0000-4000-8000-00000000002'||n)::uuid,'Corte',50,50,'Cliente Teste','81999999999',
  now()-interval '2 hours',now()-interval '90 minutes','scheduled'
from generate_series(1,5) n;
-- Vale do mês corrente nas lojas liberadas, para fechar o mês pela RPC (065).
insert into public.barber_advances(id,barbershop_id,barber_id,barber_name,amount,description,occurred_at,status,idempotency_key,created_by)
select ('eeee0058-0000-4000-8000-00000000009'||n)::uuid, ('eeee0058-0000-4000-8000-00000000000'||n)::uuid,
  ('eeee0058-0000-4000-8000-00000000001'||n)::uuid,'Barber '||n,10,'Vale',now(),'active',
  't58-adv-close-'||n,('eeee0058-0000-4000-8000-00000000003'||n)::uuid
from generate_series(3,5) n;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
  values ('eeee0058-0000-4000-8000-000000000071','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'Cliente Teste','81999999999',now()-interval '1 hour',now()-interval '30 minutes','completed');
-- saldo de comissao do mes corrente p/ pagamento alcancar a insercao (loja 1)
insert into public.financial_records(appointment_id,barbershop_id,barber_id,service_id,service_type,service_value,commission_rate,commission_value,completed_at)
  values ('eeee0058-0000-4000-8000-000000000071','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','eeee0058-0000-4000-8000-000000000021','Corte',50,50,25,now());
-- vale e pagamento preexistentes p/ estorno (loja 1), gravados como admin
insert into public.barber_advances(id,barbershop_id,barber_id,barber_name,amount,description,occurred_at,status,idempotency_key,created_by)
  values ('eeee0058-0000-4000-8000-000000000061','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','Barber 1',10,'Vale',now(),'active','t58-adv-1','eeee0058-0000-4000-8000-000000000031');
insert into public.commission_payments(id,barbershop_id,barber_id,barber_name,period_month,commission_amount,advances_amount,balance_amount,amount_paid,payment_method,paid_at,status,idempotency_key,created_by)
  values ('eeee0058-0000-4000-8000-000000000062','eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','Barber 1',to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),25,0,25,5,'pix',now(),'paid','t58-pay-1','eeee0058-0000-4000-8000-000000000031');
insert into public.financial_month_closings(barbershop_id,period_month,totals,closed_by,closed_at)
  values ('eeee0058-0000-4000-8000-000000000001','2026-11','{}'::jsonb,'eeee0058-0000-4000-8000-000000000031',now());


set local role authenticated;
select set_config('request.jwt.claims','{"sub":"eeee0058-0000-4000-8000-000000000031","role":"authenticated"}',true);
-- leitura liberada na loja bloqueada
select lives_ok($$select count(*) from public.get_internal_appointments()$$,'leitura agenda bloqueada');
select lives_ok($$select count(*) from public.barbers where barbershop_id='eeee0058-0000-4000-8000-000000000001'$$,'leitura barbeiros bloqueada');
-- editar/reagendar agendamento
select throws_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000041','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'2030-01-07T11:00Z','2030-01-07T11:30Z','scheduled',null)$$,'P0001','BILLING_WRITE_PAUSED','editar agendamento');
-- reativar cancelado p/ futuro
select throws_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000051','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'2030-01-07T10:00Z','2030-01-07T10:30Z','scheduled',null)$$,'P0001','BILLING_WRITE_PAUSED','reativar cancelado');
-- concluir + financeiro
select throws_ok($$select * from public.complete_appointment_with_financial_record('eeee0058-0000-4000-8000-000000000081')$$,'P0001','BILLING_WRITE_PAUSED','concluir atendimento');
-- vales: lancar e estornar
select throws_ok($$select * from public.create_barber_advance('eeee0058-0000-4000-8000-000000000011',10,'Vale',now(),'t58-adv-2')$$,'P0001','BILLING_WRITE_PAUSED','lancar vale');
select throws_ok($$select * from public.reverse_barber_advance('eeee0058-0000-4000-8000-000000000061','teste')$$,'P0001','BILLING_WRITE_PAUSED','estornar vale');
-- pagamentos de comissao: registrar e estornar
select throws_ok($$select * from public.create_commission_payment('eeee0058-0000-4000-8000-000000000011',to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),10,'pix',now(),null,25,0,25,'t58-pay-2')$$,'P0001','BILLING_WRITE_PAUSED','pagar comissao');
select throws_ok($$select * from public.reverse_commission_payment('eeee0058-0000-4000-8000-000000000062','teste')$$,'P0001','BILLING_WRITE_PAUSED','estornar pagamento');
-- fechar e reabrir mes (escrita direta)
select throws_ok($$select * from public.close_financial_month(to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),pg_temp.closing_snapshot('eeee0058-0000-4000-8000-000000000001','Barber 1'))$$,'P0001','BILLING_WRITE_PAUSED','fechar mes');
select throws_ok($$select * from public.reopen_financial_month('2026-11')$$,'P0001','BILLING_WRITE_PAUSED','reabrir mes');
-- CRUD barbeiros/servicos/horarios
select throws_ok($$insert into public.barbers(name,barbershop_id,active) values ('Novo','eeee0058-0000-4000-8000-000000000001',true)$$,'P0001','BILLING_WRITE_PAUSED','criar barbeiro');
select throws_ok($$update public.barbers set name='Outro' where id='eeee0058-0000-4000-8000-000000000011'$$,'P0001','BILLING_WRITE_PAUSED','editar barbeiro');
select throws_ok($$delete from public.barbers where id='eeee0058-0000-4000-8000-000000000011'$$,'P0001','BILLING_WRITE_PAUSED','excluir barbeiro');
select throws_ok($$insert into public.services(name,barbershop_id,price,duration_minutes,commission_rate) values ('Barba','eeee0058-0000-4000-8000-000000000001',30,30,50)$$,'P0001','BILLING_WRITE_PAUSED','criar servico');
select throws_ok($$update public.services set price=60 where id='eeee0058-0000-4000-8000-000000000021'$$,'P0001','BILLING_WRITE_PAUSED','editar servico');
select throws_ok($$delete from public.services where id='eeee0058-0000-4000-8000-000000000021'$$,'P0001','BILLING_WRITE_PAUSED','excluir servico');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values ('eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011',1,'09:00','18:00')$$,'P0001','BILLING_WRITE_PAUSED','criar jornada');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values ('eeee0058-0000-4000-8000-000000000001','eeee0058-0000-4000-8000-000000000011','2030-02-01T00:00Z','2030-02-02T00:00Z')$$,'P0001','BILLING_WRITE_PAUSED','criar folga');
select throws_ok($$update public.barbershops set slot_step_minutes=15 where id='eeee0058-0000-4000-8000-000000000001'$$,'P0001','BILLING_WRITE_PAUSED','mudar horarios loja');
-- excecoes: cancelar sem outra mudança; aparencia sem mudar horarios
select lives_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000041','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000011','Barber 1','eeee0058-0000-4000-8000-000000000021','Corte',50,50,'2030-01-07T09:00Z','2030-01-07T09:30Z','cancelled',null)$$,'cancelar agendamento');
select lives_ok($$update public.barbershops set description='Nova descricao' where id='eeee0058-0000-4000-8000-000000000001'$$,'aparencia sem horarios');
select set_config('request.jwt.claims','{"sub":"eeee0058-0000-4000-8000-000000000032","role":"authenticated"}',true);
select throws_ok($$update public.services set price=60 where id='eeee0058-0000-4000-8000-000000000022'$$,'P0001','BILLING_WRITE_PAUSED','cancelada: editar servico');
select throws_ok($$select * from public.complete_appointment_with_financial_record('eeee0058-0000-4000-8000-000000000082')$$,'P0001','BILLING_WRITE_PAUSED','cancelada: concluir');
select lives_ok($$select count(*) from public.get_internal_appointments()$$,'cancelada: leitura');
select set_config('request.jwt.claims','{"sub":"eeee0058-0000-4000-8000-000000000033","role":"authenticated"}',true);
select lives_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000043','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000013','Barber 3','eeee0058-0000-4000-8000-000000000023','Corte',50,50,'2030-01-07T11:00Z','2030-01-07T11:30Z','scheduled',null)$$,'fundadora: editar agendamento');
select lives_ok($$select * from public.complete_appointment_with_financial_record('eeee0058-0000-4000-8000-000000000083')$$,'fundadora: concluir');
select lives_ok($$insert into public.services(name,barbershop_id,price,duration_minutes,commission_rate) values ('Barba','eeee0058-0000-4000-8000-000000000003',30,30,50)$$,'fundadora: criar servico');
select lives_ok($$select * from public.create_barber_advance('eeee0058-0000-4000-8000-000000000013',10,'Vale',now(),'t58-adv-3')$$,'fundadora: lancar vale');
select lives_ok($$select * from public.close_financial_month(to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),pg_temp.closing_snapshot('eeee0058-0000-4000-8000-000000000003','Barber 3'))$$,'fundadora: fechar mes');
select set_config('request.jwt.claims','{"sub":"eeee0058-0000-4000-8000-000000000034","role":"authenticated"}',true);
select lives_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000044','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000014','Barber 4','eeee0058-0000-4000-8000-000000000024','Corte',50,50,'2030-01-07T11:00Z','2030-01-07T11:30Z','scheduled',null)$$,'trial: editar agendamento');
select lives_ok($$select * from public.complete_appointment_with_financial_record('eeee0058-0000-4000-8000-000000000084')$$,'trial: concluir');
select lives_ok($$insert into public.services(name,barbershop_id,price,duration_minutes,commission_rate) values ('Barba','eeee0058-0000-4000-8000-000000000004',30,30,50)$$,'trial: criar servico');
select lives_ok($$select * from public.create_barber_advance('eeee0058-0000-4000-8000-000000000014',10,'Vale',now(),'t58-adv-4')$$,'trial: lancar vale');
select lives_ok($$select * from public.close_financial_month(to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),pg_temp.closing_snapshot('eeee0058-0000-4000-8000-000000000004','Barber 4'))$$,'trial: fechar mes');
select set_config('request.jwt.claims','{"sub":"eeee0058-0000-4000-8000-000000000035","role":"authenticated"}',true);
select lives_ok($$select * from public.update_owner_appointment('eeee0058-0000-4000-8000-000000000045','Cliente Teste','81999999999','eeee0058-0000-4000-8000-000000000015','Barber 5','eeee0058-0000-4000-8000-000000000025','Corte',50,50,'2030-01-07T11:00Z','2030-01-07T11:30Z','scheduled',null)$$,'tolerancia: editar agendamento');
select lives_ok($$select * from public.complete_appointment_with_financial_record('eeee0058-0000-4000-8000-000000000085')$$,'tolerancia: concluir');
select lives_ok($$insert into public.services(name,barbershop_id,price,duration_minutes,commission_rate) values ('Barba','eeee0058-0000-4000-8000-000000000005',30,30,50)$$,'tolerancia: criar servico');
select lives_ok($$select * from public.create_barber_advance('eeee0058-0000-4000-8000-000000000015',10,'Vale',now(),'t58-adv-5')$$,'tolerancia: lancar vale');
select lives_ok($$select * from public.close_financial_month(to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),pg_temp.closing_snapshot('eeee0058-0000-4000-8000-000000000005','Barber 5'))$$,'tolerancia: fechar mes');

reset role;
select * from finish();
rollback;
