-- Migração 077: credencial de servidor somente leitura nas tabelas.
-- Prova que service_role não escreve direto em nenhuma tabela (nem em
-- appointments, o bypass original), que as leituras diretas do servidor
-- e as RPCs security definer continuam funcionando e que objeto novo
-- nasce somente leitura para service_role. Fixtures transacionais.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

create function pg_temp.hardening_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0077-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.hardening_id(integer) to service_role;

insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.hardening_id(1), 'Hardening fixture', 'hardening-fixture-077', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.tenant_subscriptions(barbershop_id, plan_code, status)
values (pg_temp.hardening_id(1), 'essencial', 'active');
insert into public.barbers(id, name, barbershop_id) values
  (pg_temp.hardening_id(3), 'Barbeiro Fixture', pg_temp.hardening_id(1));
insert into public.services(id, name, barbershop_id, price, duration_minutes, commission_rate) values
  (pg_temp.hardening_id(4), 'Corte', pg_temp.hardening_id(1), 50, 30, 40);

-- Nenhuma concessão de escrita direta resta para service_role em
-- tabelas/visões dos schemas public e private, nenhuma concessão em
-- sequência e nenhuma concessão de escrita por coluna.
select is((
  select count(*)::bigint from (
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
     where n.nspname in ('public', 'private')
       and a.grantee = 'service_role'::regrole::oid
       and ((c.relkind in ('r', 'p', 'v', 'm', 'f')
             and a.privilege_type <> 'SELECT')
         or c.relkind = 'S')
    union all
    select 1
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute att on att.attrelid = c.oid
      cross join lateral aclexplode(att.attacl) a
     where n.nspname in ('public', 'private')
       and c.relkind in ('r', 'p', 'v', 'f')
       and a.grantee = 'service_role'::regrole::oid
       and a.privilege_type <> 'SELECT'
  ) write_grants
), 0::bigint, 'service_role sem escrita direta em tabela, visao, sequencia ou coluna');

select ok(not has_table_privilege('service_role', 'public.appointments', 'INSERT')
  and not has_any_column_privilege('service_role', 'public.appointments', 'INSERT'),
  'service_role sem INSERT direto em appointments');
select ok((select bool_and(not has_table_privilege(
    'service_role', 'public.appointments', privilege))
  from unnest(array['UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) privilege),
  'service_role sem UPDATE, DELETE, TRUNCATE, REFERENCES ou TRIGGER em appointments');
select ok((select bool_and(not has_table_privilege(role_name, 'public.appointments', 'INSERT'))
  from unnest(array['anon', 'authenticated']) role_name),
  'anon e authenticated seguem sem INSERT direto em appointments');
select ok(has_function_privilege('service_role',
    'public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)', 'EXECUTE')
  and not has_function_privilege('anon',
    'public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated',
    'public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)', 'EXECUTE'),
  'criacao publica executavel somente pelo servidor');

-- Escrita direta com a credencial de servidor é recusada no banco.
set local role service_role;
select throws_ok(
  format($$insert into public.appointments (id, barbershop_id) values (%L, %L)$$,
    pg_temp.hardening_id(10), pg_temp.hardening_id(1)),
  '42501', null, 'INSERT direto em appointments recusado para service_role');
select throws_ok(
  $$update public.appointments set id = id where false$$,
  '42501', null, 'UPDATE direto em appointments recusado para service_role');
select throws_ok(
  $$delete from public.appointments where false$$,
  '42501', null, 'DELETE direto em appointments recusado para service_role');
select throws_ok(
  $$truncate public.appointments$$,
  '42501', null, 'TRUNCATE em appointments recusado para service_role');

-- As leituras diretas que o servidor faz hoje continuam funcionando.
select ok(
  (select count(*) >= 0 from public.barbershops)
  and (select count(*) >= 0 from public.barbers)
  and (select count(*) >= 0 from public.services)
  and (select count(*) >= 0 from public.loyalty_cards)
  and (select count(*) >= 0 from public.loyalty_programs),
  'leituras diretas do servidor preservadas');

-- A RPC pública continua criando a reserva pelo caminho oficial.
select set_config('test.hardening_start',
  ((date_trunc('day', now() at time zone 'UTC') + interval '2 days 10 hours') at time zone 'UTC')::text, true);
select set_config('test.hardening_booking', public.create_public_appointment(
  pg_temp.hardening_id(1), pg_temp.hardening_id(3), pg_temp.hardening_id(4),
  'Cliente Fixture', '81999991234',
  current_setting('test.hardening_start')::timestamptz,
  current_setting('test.hardening_start')::timestamptz + interval '30 minutes',
  null, pg_temp.hardening_id(201))::text, true);
select ok(current_setting('test.hardening_booking') is not null
  and current_setting('test.hardening_booking') <> '',
  'RPC publica cria reserva com a credencial de servidor');
reset role;
select is(
  (select count(*) from public.appointments where barbershop_id = pg_temp.hardening_id(1)),
  1::bigint, 'reserva criada pela RPC gravada uma unica vez');

-- Objeto novo nasce somente leitura para service_role.
create table public.service_role_hardening_probe (id integer);
create sequence public.service_role_hardening_probe_seq;
select ok(has_table_privilege('service_role', 'public.service_role_hardening_probe', 'SELECT')
  and not has_table_privilege('service_role', 'public.service_role_hardening_probe', 'INSERT')
  and not has_table_privilege('service_role', 'public.service_role_hardening_probe', 'UPDATE')
  and not has_table_privilege('service_role', 'public.service_role_hardening_probe', 'DELETE'),
  'tabela nova nasce somente leitura para service_role');
select ok(not has_sequence_privilege('service_role',
    'public.service_role_hardening_probe_seq', 'USAGE')
  and not has_sequence_privilege('service_role',
    'public.service_role_hardening_probe_seq', 'SELECT')
  and not has_sequence_privilege('service_role',
    'public.service_role_hardening_probe_seq', 'UPDATE'),
  'sequencia nova nasce sem concessao para service_role');
select ok(not has_schema_privilege('service_role', 'public', 'CREATE'),
  'service_role nao cria objeto no schema public');

-- SELECT de diagnóstico e EXECUTE das RPCs do servidor ficam.
select ok(has_table_privilege('service_role', 'public.appointments', 'SELECT'),
  'SELECT direto de appointments preservado nesta fase');
select ok(has_function_privilege('service_role',
  'public.billing_owner_context(uuid)', 'EXECUTE'),
  'RPC de cobranca segue executavel pelo servidor');
select ok(has_function_privilege('service_role',
  'public.get_loyalty_card_by_token_hash(text)', 'EXECUTE'),
  'RPC de selos segue executavel pelo servidor');

select * from finish();
rollback;
