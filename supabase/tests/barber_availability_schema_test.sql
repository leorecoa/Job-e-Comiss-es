-- Local fixtures only; all changes roll back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(76);

select has_column('public','barbers','availability_mode','availability mode exists');
select col_not_null('public','barbers','availability_mode','mode cannot be null');
select col_default_is('public','barbers','availability_mode','inherit','mode defaults to inherit');
select is((select availability_mode from public.barbers where id='11111111-1111-4111-8111-111111111111'), 'inherit', 'existing seeded barber inherits');
select lives_ok($$update public.barbers set availability_mode='inherit' where id='11111111-1111-4111-8111-111111111111'$$, 'accepts inherit');
select lives_ok($$update public.barbers set availability_mode='custom' where id='11111111-1111-4111-8111-111111111111'$$, 'accepts custom');
select throws_ok($$update public.barbers set availability_mode='invalid' where id='11111111-1111-4111-8111-111111111111'$$,'23514',null,'invalid mode rejected');
insert into public.barbers(id,barbershop_id,name) values('eeee0024-0000-4000-8000-000000000003','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','Availability second barber');
insert into auth.users(id,aud,role,email) values
('eeee0024-0000-4000-8000-000000000001','authenticated','authenticated','availability-owner@example.test'),
('eeee0024-0000-4000-8000-000000000002','authenticated','authenticated','availability-barber@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values
('eeee0024-0000-4000-8000-000000000001','owner',true,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',null),
('eeee0024-0000-4000-8000-000000000002','barber',true,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111');
reset role;
select has_table('public','barber_working_hours','barber_working_hours exists');
select ok((select relrowsecurity from pg_class where oid='public.barber_working_hours'::regclass),'barber_working_hours RLS enabled');
select ok(not has_table_privilege('anon','public.barber_working_hours','SELECT,INSERT,UPDATE,DELETE'),'barber_working_hours anon has no CRUD');
select ok(not exists(select 1 from information_schema.table_privileges where table_schema='public' and table_name='barber_working_hours' and grantee='PUBLIC'),'barber_working_hours PUBLIC has no grants');
select ok(has_table_privilege('authenticated','public.barber_working_hours','SELECT'),'barber_working_hours authenticated SELECT available under RLS');
select ok(has_table_privilege('authenticated','public.barber_working_hours','INSERT'),'barber_working_hours authenticated INSERT available under RLS');
select ok(has_table_privilege('authenticated','public.barber_working_hours','UPDATE'),'barber_working_hours authenticated UPDATE available under RLS');
select ok(has_table_privilege('authenticated','public.barber_working_hours','DELETE'),'barber_working_hours authenticated DELETE available under RLS');
select ok(has_table_privilege('service_role','public.barber_working_hours','SELECT') and not has_table_privilege('service_role','public.barber_working_hours','INSERT') and not has_table_privilege('service_role','public.barber_working_hours','UPDATE') and not has_table_privilege('service_role','public.barber_working_hours','DELETE'),'barber_working_hours service role read-only (077)');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','22222222-2222-4222-8222-222222222222',1,'09:00','12:00')$$,'23503',null,'barber_working_hours composite FK rejects cross-tenant barber even bypassing RLS');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',-1,'09:00','12:00')$$,'23514',null,'working hours rejects invalid weekday or interval: -1,09:00,12:00');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',7,'09:00','12:00')$$,'23514',null,'working hours rejects invalid weekday or interval: 7,09:00,12:00');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',1,'12:00','12:00')$$,'23514',null,'working hours rejects invalid weekday or interval: 1,12:00,12:00');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',1,'23:00','02:00')$$,'23514',null,'working hours rejects invalid weekday or interval: 1,23:00,02:00');
insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','22222222-2222-4222-8222-222222222222',1,'09:00','12:00');
insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time,updated_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','eeee0024-0000-4000-8000-000000000003',1,'09:00','12:00','2000-01-01T00:00Z');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.barber_working_hours where barbershop_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'),0::bigint,'barber_working_hours owner cannot read foreign tenant');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','22222222-2222-4222-8222-222222222222',1,'09:00','12:00')$$,'42501',null,'barber_working_hours owner cannot insert foreign tenant');
select lives_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',1,'09:00','12:00')$$,'barber_working_hours owner creates own row');
select is((select count(*) from public.barber_working_hours where barber_id='11111111-1111-4111-8111-111111111111'),1::bigint,'barber_working_hours owner reads created row');
select lives_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',1,'13:00','18:00')$$,'barber_working_hours permits multiple intervals (time off overlaps allowed)');
select is((select count(*) from public.barber_working_hours where barber_id='11111111-1111-4111-8111-111111111111'),2::bigint,'barber_working_hours both intervals persist');
select results_eq($$with changed as(update public.barber_working_hours set end_time='11:00' where barber_id='eeee0024-0000-4000-8000-000000000003' returning id) select count(*) from changed$$,$$select 1::bigint$$,'barber_working_hours owner updates own tenant');
select ok((select updated_at=now() from public.barber_working_hours where barber_id='eeee0024-0000-4000-8000-000000000003'),'barber_working_hours standard updated_at trigger applied');
select results_eq($$with changed as(update public.barber_working_hours set end_time='11:00' where barber_id='22222222-2222-4222-8222-222222222222' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_working_hours owner cannot update foreign tenant');
select throws_ok($$update public.barber_working_hours set barbershop_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',barber_id='22222222-2222-4222-8222-222222222222' where barber_id='eeee0024-0000-4000-8000-000000000003'$$,'42501',null,'barber_working_hours owner cannot move row to foreign tenant');
-- Keep this FK test independent of the overlap constraint introduced in 025.
select throws_ok($$update public.barber_working_hours set barber_id='22222222-2222-4222-8222-222222222222', weekday=2 where barber_id='eeee0024-0000-4000-8000-000000000003'$$,'23503',null,'barber_working_hours update cannot introduce mismatched barber');
select results_eq($$with changed as(delete from public.barber_working_hours where barber_id='22222222-2222-4222-8222-222222222222' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_working_hours owner cannot delete foreign tenant');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.barber_working_hours),2::bigint,'barber_working_hours barber sees only own two rows');
select is((select count(*) from public.barber_working_hours where barber_id<>'11111111-1111-4111-8111-111111111111'),0::bigint,'barber_working_hours no other barber or tenant visible');
select throws_ok($$insert into public.barber_working_hours(barbershop_id,barber_id,weekday,start_time,end_time) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111',1,'09:00','12:00')$$,'42501',null,'barber_working_hours barber cannot insert own row');
select results_eq($$with changed as(update public.barber_working_hours set end_time='11:00' where barber_id='11111111-1111-4111-8111-111111111111' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_working_hours barber cannot update own rows');
select results_eq($$with changed as(delete from public.barber_working_hours where barber_id='11111111-1111-4111-8111-111111111111' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_working_hours barber cannot delete own rows');
select is((select count(*) from public.barber_working_hours),2::bigint,'barber_working_hours denied mutations preserve own rows');
set local role anon;
select throws_ok($$select * from public.barber_working_hours$$,'42501',null,'barber_working_hours anon direct read denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$with changed as(delete from public.barber_working_hours where barber_id='eeee0024-0000-4000-8000-000000000003' returning id) select count(*) from changed$$,$$select 1::bigint$$,'barber_working_hours owner deletes own tenant row');
reset role;
update public.profiles set active=false where id='eeee0024-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.barber_working_hours),0::bigint,'barber_working_hours inactive owner sees nothing');
reset role;
update public.profiles set active=true where id='eeee0024-0000-4000-8000-000000000001';
reset role;
select has_table('public','barber_time_off','barber_time_off exists');
select ok((select relrowsecurity from pg_class where oid='public.barber_time_off'::regclass),'barber_time_off RLS enabled');
select ok(not has_table_privilege('anon','public.barber_time_off','SELECT,INSERT,UPDATE,DELETE'),'barber_time_off anon has no CRUD');
select ok(not exists(select 1 from information_schema.table_privileges where table_schema='public' and table_name='barber_time_off' and grantee='PUBLIC'),'barber_time_off PUBLIC has no grants');
select ok(has_table_privilege('authenticated','public.barber_time_off','SELECT'),'barber_time_off authenticated SELECT available under RLS');
select ok(has_table_privilege('authenticated','public.barber_time_off','INSERT'),'barber_time_off authenticated INSERT available under RLS');
select ok(has_table_privilege('authenticated','public.barber_time_off','UPDATE'),'barber_time_off authenticated UPDATE available under RLS');
select ok(has_table_privilege('authenticated','public.barber_time_off','DELETE'),'barber_time_off authenticated DELETE available under RLS');
select ok(has_table_privilege('service_role','public.barber_time_off','SELECT') and not has_table_privilege('service_role','public.barber_time_off','INSERT') and not has_table_privilege('service_role','public.barber_time_off','UPDATE') and not has_table_privilege('service_role','public.barber_time_off','DELETE'),'barber_time_off service role read-only (077)');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','22222222-2222-4222-8222-222222222222','2030-01-01T09:00Z','2030-01-01T12:00Z')$$,'23503',null,'barber_time_off composite FK rejects cross-tenant barber even bypassing RLS');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','2030-01-01T12:00Z','2030-01-01T12:00Z')$$,'23514',null,'time off rejects empty/reversed interval');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','2030-01-02T12:00Z','2030-01-01T12:00Z')$$,'23514',null,'time off rejects empty/reversed interval');
insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','22222222-2222-4222-8222-222222222222','2030-01-01T09:00Z','2030-01-01T12:00Z');
insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at,updated_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','eeee0024-0000-4000-8000-000000000003','2030-01-01T09:00Z','2030-01-01T12:00Z','2000-01-01T00:00Z');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.barber_time_off where barbershop_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'),0::bigint,'barber_time_off owner cannot read foreign tenant');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2','22222222-2222-4222-8222-222222222222','2030-01-01T09:00Z','2030-01-01T12:00Z')$$,'42501',null,'barber_time_off owner cannot insert foreign tenant');
select lives_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','2030-01-01T09:00Z','2030-01-01T12:00Z')$$,'barber_time_off owner creates own row');
select is((select count(*) from public.barber_time_off where barber_id='11111111-1111-4111-8111-111111111111'),1::bigint,'barber_time_off owner reads created row');
select lives_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','2030-01-01T09:00Z','2030-01-01T12:00Z')$$,'barber_time_off permits multiple intervals (time off overlaps allowed)');
select is((select count(*) from public.barber_time_off where barber_id='11111111-1111-4111-8111-111111111111'),2::bigint,'barber_time_off both intervals persist');
select results_eq($$with changed as(update public.barber_time_off set ends_at='2030-01-01T11:00Z' where barber_id='eeee0024-0000-4000-8000-000000000003' returning id) select count(*) from changed$$,$$select 1::bigint$$,'barber_time_off owner updates own tenant');
select ok((select updated_at=now() from public.barber_time_off where barber_id='eeee0024-0000-4000-8000-000000000003'),'barber_time_off standard updated_at trigger applied');
select results_eq($$with changed as(update public.barber_time_off set ends_at='2030-01-01T11:00Z' where barber_id='22222222-2222-4222-8222-222222222222' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_time_off owner cannot update foreign tenant');
select throws_ok($$update public.barber_time_off set barbershop_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',barber_id='22222222-2222-4222-8222-222222222222' where barber_id='eeee0024-0000-4000-8000-000000000003'$$,'42501',null,'barber_time_off owner cannot move row to foreign tenant');
select throws_ok($$update public.barber_time_off set barber_id='22222222-2222-4222-8222-222222222222' where barber_id='eeee0024-0000-4000-8000-000000000003'$$,'23503',null,'barber_time_off update cannot introduce mismatched barber');
select results_eq($$with changed as(delete from public.barber_time_off where barber_id='22222222-2222-4222-8222-222222222222' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_time_off owner cannot delete foreign tenant');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*) from public.barber_time_off),2::bigint,'barber_time_off barber sees only own two rows');
select is((select count(*) from public.barber_time_off where barber_id<>'11111111-1111-4111-8111-111111111111'),0::bigint,'barber_time_off no other barber or tenant visible');
select throws_ok($$insert into public.barber_time_off(barbershop_id,barber_id,starts_at,ends_at) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1','11111111-1111-4111-8111-111111111111','2030-01-01T09:00Z','2030-01-01T12:00Z')$$,'42501',null,'barber_time_off barber cannot insert own row');
select results_eq($$with changed as(update public.barber_time_off set ends_at='2030-01-01T11:00Z' where barber_id='11111111-1111-4111-8111-111111111111' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_time_off barber cannot update own rows');
select results_eq($$with changed as(delete from public.barber_time_off where barber_id='11111111-1111-4111-8111-111111111111' returning id) select count(*) from changed$$,$$select 0::bigint$$,'barber_time_off barber cannot delete own rows');
select is((select count(*) from public.barber_time_off),2::bigint,'barber_time_off denied mutations preserve own rows');
set local role anon;
select throws_ok($$select * from public.barber_time_off$$,'42501',null,'barber_time_off anon direct read denied');
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq($$with changed as(delete from public.barber_time_off where barber_id='eeee0024-0000-4000-8000-000000000003' returning id) select count(*) from changed$$,$$select 1::bigint$$,'barber_time_off owner deletes own tenant row');
reset role;
update public.profiles set active=false where id='eeee0024-0000-4000-8000-000000000001';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0024-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*) from public.barber_time_off),0::bigint,'barber_time_off inactive owner sees nothing');
reset role;
update public.profiles set active=true where id='eeee0024-0000-4000-8000-000000000001';
-- Sem CRUD direto do navegador em appointments: só RPCs controladas.
select ok(not has_table_privilege('anon','public.appointments','SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('authenticated','public.appointments','SELECT,INSERT,UPDATE,DELETE')
  and not exists(select 1 from pg_policies where schemaname='public'
    and tablename='appointments' and cmd in ('INSERT','DELETE','ALL')),
  'appointments sem CRUD direto do navegador');

select * from finish();
rollback;
