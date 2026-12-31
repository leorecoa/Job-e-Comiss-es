-- Local fixtures only, including simulated appointments/time off. All roll back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(59);
alter default privileges for role postgres
  grant execute on functions to anon, authenticated, service_role;
-- Dia de teste dinâmico: segunda-feira entre 8 e 14 dias à frente, dentro
-- do horizonte público de 60 dias (migração 066).
create function pg_temp.test_day() returns date language sql stable as $$
  select current_date + ((8 - extract(isodow from current_date)::integer) % 7) + 7
$$;

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes) values
('eeee0026-0000-4000-8000-000000000001','Availability fixture','availability-engine','UTC',30),
('eeee0026-0000-4000-8000-000000000002','Other fixture','availability-other','UTC',30);
insert into public.tenant_subscriptions(barbershop_id,plan_code,status) values('eeee0026-0000-4000-8000-000000000001','founding_partner','active'),('eeee0026-0000-4000-8000-000000000002','founding_partner','active');
insert into public.barbers(id,name,barbershop_id) values('eeee0026-0000-4000-8000-000000000003','Fixture barber','eeee0026-0000-4000-8000-000000000001'),('eeee0026-0000-4000-8000-000000000004','Foreign barber','eeee0026-0000-4000-8000-000000000002');
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate) values
('eeee0026-0000-4000-8000-000000000005','Fixture service','eeee0026-0000-4000-8000-000000000001',50,30,40),('eeee0026-0000-4000-8000-000000000006','Foreign service','eeee0026-0000-4000-8000-000000000002',50,30,40);
select ok((select prosecdef from pg_proc where oid='public.get_public_availability_by_slug(text,uuid,uuid,date)'::regprocedure),'RPC is SECURITY DEFINER');
select is((select proconfig from pg_proc where oid='public.get_public_availability_by_slug(text,uuid,uuid,date)'::regprocedure),array['search_path=pg_catalog'],'safe search path');
select is(pg_get_function_result('public.get_public_availability_by_slug(text,uuid,uuid,date)'::regprocedure),'TABLE(start_at timestamp with time zone, end_at timestamp with time zone)','only slot timestamps returned');
select ok(not has_function_privilege('anon','public.get_public_availability_by_slug(text,uuid,uuid,date)','execute'),'anon has no execute');
set local role anon;
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'42501',null,'anon cannot call engine');
reset role;
select ok(not has_function_privilege('authenticated','public.get_public_availability_by_slug(text,uuid,uuid,date)','execute'),'authenticated has no execute');
set local role authenticated;
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'42501',null,'authenticated cannot call engine');
reset role;
select ok(not exists(select 1 from information_schema.routine_privileges where routine_schema='public' and routine_name='get_public_availability_by_slug' and grantee='PUBLIC' and privilege_type='EXECUTE'),'PUBLIC has no execute');
select ok(has_function_privilege('service_role','public.get_public_availability_by_slug(text,uuid,uuid,date)','execute'),'proxy service_role can execute');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','09:00','close','12:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
set local role service_role;
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),6::bigint,'inherit normal');
reset role;
select results_eq($$select start_at,end_at from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day()) order by start_at limit 1$$,$$select ((pg_temp.test_day() + time '09:00') at time zone 'UTC'),((pg_temp.test_day() + time '09:30') at time zone 'UTC')$$,'exact first slot');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',false,'open','09:00','close','12:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),0::bigint,'inherit closed');
update public.barbershops set business_hours=null where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid business hours rejected');
update public.barbershops set business_hours='[]'::jsonb where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid business hours rejected');
update public.barbershops set business_hours='{}'::jsonb where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid business hours rejected');
update public.barbershops set business_hours='{"monday":[{"active":true,"open":"09:00","close":"12:00"}]}'::jsonb where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid business hours rejected');
update public.barbershops set business_hours='{"monday":{"active":"true","open":"09:00","close":"12:00"}}'::jsonb where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid business hours rejected');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','25:00','close','26:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','invalid hours rejected');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','23:00','close','02:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BUSINESS_HOURS','overnight rejected');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','09:00','close','12:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
update public.services set duration_minutes=60 where id='eeee0026-0000-4000-8000-000000000005';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),5::bigint,'duration 60 step 30');
select ok((select bool_and(end_at-start_at=interval '60 minutes' and end_at<=((pg_temp.test_day() + time '12:00') at time zone 'UTC')) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),'exact 60 minutes and full fit');
update public.services set duration_minutes=45 where id='eeee0026-0000-4000-8000-000000000005';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),5::bigint,'duration 45 step 30');
select ok((select bool_and(end_at-start_at=interval '45 minutes' and end_at<=((pg_temp.test_day() + time '12:00') at time zone 'UTC')) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),'exact 45 minutes and full fit');
update public.services set duration_minutes=30 where id='eeee0026-0000-4000-8000-000000000005';
update public.barbershops set slot_step_minutes=null where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_SLOT_STEP_REQUIRED','missing step fails closed');
update public.barbershops set slot_step_minutes=0 where id='eeee0026-0000-4000-8000-000000000001';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),31::bigint,'configured step clamped to 5');
update public.barbershops set slot_step_minutes=200 where id='eeee0026-0000-4000-8000-000000000001';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),2::bigint,'configured step clamped to 120');
update public.barbershops set slot_step_minutes=30,operational_timezone=null,financial_timezone='America/Recife' where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED','no financial timezone fallback');
update public.barbers set availability_mode='custom' where id='eeee0026-0000-4000-8000-000000000003';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_TIMEZONE_REQUIRED','custom also requires timezone');
update public.barbershops set operational_timezone='UTC',business_hours=null where id='eeee0026-0000-4000-8000-000000000001';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),0::bigint,'custom without interval is day off');
insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values
('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003',1,'09:10','10:10'),('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003',1,'13:15','14:15');
select results_eq($$select start_at from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,$$select unnest(array[((pg_temp.test_day() + time '09:10') at time zone 'UTC'),((pg_temp.test_day() + time '09:40') at time zone 'UTC'),((pg_temp.test_day() + time '13:15') at time zone 'UTC'),((pg_temp.test_day() + time '13:45') at time zone 'UTC')])$$,'custom multiple intervals each anchor their own step');
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day() + 1)),0::bigint,'custom another weekday closed');
update public.services set duration_minutes=90 where id='eeee0026-0000-4000-8000-000000000005';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),0::bigint,'slot cannot bridge separate intervals');
update public.services set duration_minutes=30 where id='eeee0026-0000-4000-8000-000000000005';
update public.barbers set availability_mode='inherit' where id='eeee0026-0000-4000-8000-000000000003';
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','09:00','close','12:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003',((pg_temp.test_day() + time '09:15') at time zone 'UTC'),((pg_temp.test_day() + time '09:45') at time zone 'UTC'));
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),4::bigint,'partial time off removes only overlapping slots');
delete from public.barber_time_off where barber_id='eeee0026-0000-4000-8000-000000000003';
insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003',((pg_temp.test_day() + time '09:30') at time zone 'UTC'),((pg_temp.test_day() + time '10:00') at time zone 'UTC'));
select results_eq($$select start_at from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day()) order by start_at limit 2$$,$$select unnest(array[((pg_temp.test_day() + time '09:00') at time zone 'UTC'),((pg_temp.test_day() + time '10:00') at time zone 'UTC')])$$,'time off adjacency on either side allowed');
delete from public.barber_time_off where barber_id='eeee0026-0000-4000-8000-000000000003';
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,client_name,client_phone,start_at,end_at,status) values
('eeee0026-0000-4000-8000-000000000007','eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003','Fixture barber','eeee0026-0000-4000-8000-000000000005','Fixture service',50,'Fixture client','11999999999',((pg_temp.test_day() + time '09:30') at time zone 'UTC'),((pg_temp.test_day() + time '10:00') at time zone 'UTC'),'scheduled');
update public.appointments set status='scheduled' where id='eeee0026-0000-4000-8000-000000000007';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),5::bigint,'scheduled blocking contract');
update public.appointments set status='confirmed' where id='eeee0026-0000-4000-8000-000000000007';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),5::bigint,'confirmed blocking contract');
select throws_ok($$update public.appointments set status='completed' where id='eeee0026-0000-4000-8000-000000000007'$$,'P0001','APPOINTMENT_FUTURE_STATUS_CHANGE','future completed rejected');
update public.appointments set status='cancelled' where id='eeee0026-0000-4000-8000-000000000007';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),6::bigint,'cancelled blocking contract');
-- Independent status fixture: completed history cannot be reactivated by 027.
delete from public.appointments where id='eeee0026-0000-4000-8000-000000000007';
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,client_name,client_phone,start_at,end_at,status) values
('eeee0026-0000-4000-8000-000000000007','eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000003','Fixture barber','eeee0026-0000-4000-8000-000000000005','Fixture service',50,'Fixture client','11999999999',((pg_temp.test_day() + time '09:30') at time zone 'UTC'),((pg_temp.test_day() + time '10:00') at time zone 'UTC'),'cancelled');
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),6::bigint,'cancelled blocking contract');
update public.appointments set status='no_show' where id='eeee0026-0000-4000-8000-000000000007';
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())),6::bigint,'no_show blocking contract');
update public.appointments set status='confirmed' where id='eeee0026-0000-4000-8000-000000000007';
select results_eq($$select start_at from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day()) order by start_at limit 2$$,$$select unnest(array[((pg_temp.test_day() + time '09:00') at time zone 'UTC'),((pg_temp.test_day() + time '10:00') at time zone 'UTC')])$$,'appointment adjacency allowed');
delete from public.appointments where id='eeee0026-0000-4000-8000-000000000007';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005',null,pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BARBER','barber NULL rejected');
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000004',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BARBER','foreign barber rejected');
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000006','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_SERVICE','foreign service rejected');
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine',null,'eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_SERVICE','missing service rejected');
update public.barbers set active=false where id='eeee0026-0000-4000-8000-000000000003';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_BARBER','inactive barber rejected');
update public.barbers set active=true where id='eeee0026-0000-4000-8000-000000000003'; update public.services set active=false where id='eeee0026-0000-4000-8000-000000000005';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_SERVICE','inactive service rejected');
update public.services set active=true where id='eeee0026-0000-4000-8000-000000000005'; update public.barbershops set active=false where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_TENANT','inactive tenant rejected');
update public.barbershops set active=true where id='eeee0026-0000-4000-8000-000000000001';
select throws_ok($$select * from public.get_public_availability_by_slug('not-existing','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day())$$,'22023','PUBLIC_AVAILABILITY_INVALID_TENANT','unknown slug rejected');
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',null)$$,'22023','PUBLIC_AVAILABILITY_INVALID_DATE','NULL date rejected');
select throws_ok($$select * from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003','infinity')$$,'22023','PUBLIC_AVAILABILITY_INVALID_DATE','infinite date rejected');
select is((select count(*) from public.get_public_availability_by_slug('availability-engine','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003','2000-01-03')),0::bigint,'past day no slots');
update public.barbershops set operational_timezone='America/New_York' where id='eeee0026-0000-4000-8000-000000000001';
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','01:00','close','04:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select results_eq($$select start_at from private.get_availability_slots('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003','2030-03-10',null)$$,$$select unnest(array[timestamptz '2030-03-10T06:00Z',timestamptz '2030-03-10T06:30Z',timestamptz '2030-03-10T07:00Z',timestamptz '2030-03-10T07:30Z'])$$,'DST nonexistent 02xx starts omitted, not shifted/duplicated');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','00:00','close','03:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select results_eq($$select start_at from private.get_availability_slots('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003','2030-11-03',null) where start_at at time zone 'America/New_York'::text >= timestamp '2030-11-03 01:00' and start_at at time zone 'America/New_York'::text < timestamp '2030-11-03 02:00'$$,$$select unnest(array[timestamptz '2030-11-03T06:00Z',timestamptz '2030-11-03T06:30Z'])$$,'DST fold explicitly uses standard/later occurrence');
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','02:00','close','04:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select is((select count(*) from private.get_availability_slots('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003','2030-03-10',null)),0::bigint,'nonexistent interval boundary rejected without shifting');
set local timezone='Asia/Tokyo';
update public.barbershops set business_hours=(select jsonb_object_agg(day,jsonb_build_object('active',true,'open','09:00','close','10:00')) from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day) where id='eeee0026-0000-4000-8000-000000000001';
select results_eq($$select start_at from private.get_availability_slots('eeee0026-0000-4000-8000-000000000001','eeee0026-0000-4000-8000-000000000005','eeee0026-0000-4000-8000-000000000003',pg_temp.test_day(),null) limit 1$$,$$select ((pg_temp.test_day() + time '14:00') at time zone 'UTC')$$,'session timezone does not alter operational timezone');
select ok(has_function_privilege('service_role','public.get_public_appointment_slots_by_slug(text)','execute') and not has_function_privilege('anon','public.get_public_appointment_slots_by_slug(text)','execute') and not has_function_privilege('authenticated','public.get_public_appointment_slots_by_slug(text)','execute'),'legacy proxy ACL unchanged: get_public_appointment_slots_by_slug');
select ok(has_function_privilege('service_role','public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)','execute') and not has_function_privilege('anon','public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)','execute') and not has_function_privilege('authenticated','public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)','execute'),'legacy proxy ACL unchanged: create_public_appointment');
select ok(not has_function_privilege('service_role','public.get_public_appointment_slots(uuid)','execute') and not has_function_privilege('anon','public.get_public_appointment_slots(uuid)','execute') and not has_function_privilege('authenticated','public.get_public_appointment_slots(uuid)','execute'),'legacy base reader ACL unchanged');

select * from finish();
rollback;
