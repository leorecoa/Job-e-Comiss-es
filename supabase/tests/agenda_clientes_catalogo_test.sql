-- Migração 065: agenda, clientes e catálogo. Fixtures transacionais.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create function pg_temp.fixture_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0065-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
grant execute on function pg_temp.fixture_id(integer) to authenticated;

insert into public.barbershops(id,name,slug,operational_timezone,slot_step_minutes,business_hours)
select pg_temp.fixture_id(1),'Agenda fixture','agenda-fixture-065','UTC',30,
  (select jsonb_object_agg(day,jsonb_build_object('active',true,'open','00:00','close','23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.tenant_subscriptions(barbershop_id,plan_code,status)
values(pg_temp.fixture_id(1),'essencial','active');
insert into public.barbers(id,name,barbershop_id) values
(pg_temp.fixture_id(2),'Barbeiro Um',pg_temp.fixture_id(1)),
(pg_temp.fixture_id(3),'Barbeiro Dois',pg_temp.fixture_id(1));
insert into public.services(id,name,barbershop_id,price,duration_minutes,commission_rate) values
(pg_temp.fixture_id(4),'Corte',pg_temp.fixture_id(1),50,30,40),
(pg_temp.fixture_id(5),'Barba',pg_temp.fixture_id(1),35,30,null);
insert into auth.users(id,aud,role,email) values
(pg_temp.fixture_id(101),'authenticated','authenticated','agenda-owner@example.test'),
(pg_temp.fixture_id(102),'authenticated','authenticated','agenda-barber@example.test');
insert into public.profiles(id,role,active,barbershop_id,barber_id) values
(pg_temp.fixture_id(101),'owner',true,pg_temp.fixture_id(1),null),
(pg_temp.fixture_id(102),'barber',true,pg_temp.fixture_id(1),pg_temp.fixture_id(2))
on conflict(id) do update set role=excluded.role,active=excluded.active,
barbershop_id=excluded.barbershop_id,barber_id=excluded.barber_id;

-- Agendamento futuro amanhã às 10:00 UTC e um passado ontem às 10:00 UTC.
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
values
(pg_temp.fixture_id(10),pg_temp.fixture_id(1),pg_temp.fixture_id(2),'Barbeiro Um',pg_temp.fixture_id(4),'Corte',50,40,'Cliente Futuro','81999991234',
  (date_trunc('day',now() at time zone 'UTC') + interval '1 day 10 hours') at time zone 'UTC',
  (date_trunc('day',now() at time zone 'UTC') + interval '1 day 10 hours 30 minutes') at time zone 'UTC','scheduled');

alter table public.appointments disable trigger appointments_availability_before;
insert into public.appointments(id,barbershop_id,barber_id,barber_name,service_id,service_type,service_value,commission_rate,client_name,client_phone,start_at,end_at,status)
values
(pg_temp.fixture_id(11),pg_temp.fixture_id(1),pg_temp.fixture_id(2),'Barbeiro Um',pg_temp.fixture_id(4),'Corte',50,40,'Cliente Passado','81999991234',
  (date_trunc('day',now() at time zone 'UTC') - interval '1 day' + interval '10 hours') at time zone 'UTC',
  (date_trunc('day',now() at time zone 'UTC') - interval '1 day' + interval '10 hours 30 minutes') at time zone 'UTC','scheduled');
alter table public.appointments enable trigger appointments_availability_before;

select set_config('test.future_start',(select start_at::text from public.appointments where id=pg_temp.fixture_id(10)),true);
select set_config('test.future_end',(select end_at::text from public.appointments where id=pg_temp.fixture_id(10)),true);
select set_config('test.past_start',(select start_at::text from public.appointments where id=pg_temp.fixture_id(11)),true);
select set_config('test.past_end',(select end_at::text from public.appointments where id=pg_temp.fixture_id(11)),true);
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(101)::text,true);
set local role authenticated;

select throws_ok(
  format($$select * from public.complete_appointment_with_financial_record(%L)$$,pg_temp.fixture_id(10)),
  'P0001','FINANCIAL_COMPLETION_FUTURE_APPOINTMENT','concluir futuro bloqueado');

select throws_ok(
  format($$select * from public.update_owner_appointment(%L,'Cliente Futuro','81999991234',%L,'Nome Falso',%L,'Tipo Falso',999,99,%L,%L,'no_show',null)$$,
    pg_temp.fixture_id(10),pg_temp.fixture_id(2),pg_temp.fixture_id(4),
    current_setting('test.future_start'),current_setting('test.future_end')),
  'P0001','APPOINTMENT_FUTURE_NO_SHOW','falta futura bloqueada');

-- Corrigir serviço do passado mantendo o horário: snapshot do servidor.
select is(
  (select service_type || ':' || service_value::text || ':' || coalesce(commission_rate::text,'null')
   from public.update_owner_appointment(
     pg_temp.fixture_id(11),'Cliente Passado','81999991234',pg_temp.fixture_id(3),'Nome Falso',
     pg_temp.fixture_id(5),'Tipo Falso',999,99,
     current_setting('test.past_start')::timestamptz,
     current_setting('test.past_end')::timestamptz,
     'scheduled',null)),
  'Barba:35.00:null','correção passada deriva snapshot e preserva comissão nula');

reset role;
select is(
  (select barber_name from public.appointments where id=pg_temp.fixture_id(11)),
  'Barbeiro Dois','nome do barbeiro derivado no servidor');

select throws_ok(
  format($$update public.barbers set active=false where id=%L$$,pg_temp.fixture_id(2)),
  'P0001','CATALOG_BARBER_FUTURE_APPOINTMENTS','desativar barbeiro com futuro recusa com código claro');
select throws_ok(
  format($$update public.services set active=false where id=%L$$,pg_temp.fixture_id(4)),
  'P0001','CATALOG_SERVICE_FUTURE_APPOINTMENTS','desativar serviço com futuro recusa com código claro');

-- Comissão: dono lê, barbeiro recebe nula, leitura direta sem a coluna.
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(101)::text,true);
set local role authenticated;
select is(
  (select commission_rate from public.get_internal_services(true) where id=pg_temp.fixture_id(4)),
  40::numeric,'dono lê commission_rate pela RPC interna');
select set_config('request.jwt.claim.sub',pg_temp.fixture_id(102)::text,true);
select is(
  (select commission_rate from public.get_internal_services(true) where id=pg_temp.fixture_id(4)),
  null::numeric,'barbeiro não lê commission_rate');
select ok(
  not has_column_privilege('authenticated','public.services','commission_rate','SELECT'),
  'coluna commission_rate fora da leitura direta autenticada');
select ok(
  has_column_privilege('authenticated','public.services','name','SELECT'),
  'demais colunas do catálogo seguem legíveis');
reset role;

-- Público: antecedência mínima e horizonte máximo na criação.
select throws_ok(
  format($$select public.create_public_appointment(%L,%L,%L,'Cliente Publico','81999991234',now()+interval '10 minutes',now()+interval '40 minutes',null)$$,
    pg_temp.fixture_id(1),pg_temp.fixture_id(2),pg_temp.fixture_id(4)),
  'P0001','PUBLIC_APPOINTMENT_INVALID_TIME','antecedência mínima de 30 minutos');
select throws_ok(
  format($$select public.create_public_appointment(%L,%L,%L,'Cliente Publico','81999991234',now()+interval '61 days',now()+interval '61 days 30 minutes',null)$$,
    pg_temp.fixture_id(1),pg_temp.fixture_id(2),pg_temp.fixture_id(4)),
  'P0001','PUBLIC_APPOINTMENT_INVALID_TIME','horizonte máximo de 60 dias');

select * from finish();
rollback;
