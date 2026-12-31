-- Objeto novo no schema public nasce sem concessão ampla (migração 060).
-- Executar com: npm run test:db -- supabase/tests/default_privileges_test.sql
-- Tudo dentro de transação com rollback: nenhum objeto de prova fica.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

create table public.default_privileges_probe (id integer);
create sequence public.default_privileges_probe_seq;
create function public.default_privileges_probe_fn()
returns integer language sql as $$ select 1 $$;

select is(has_table_privilege('anon', 'public.default_privileges_probe',
    'select,insert,update,delete'), false,
  'tabela nova sem concessao para anon');
select is(has_table_privilege('authenticated', 'public.default_privileges_probe',
    'select,insert,update,delete'), false,
  'tabela nova sem concessao para authenticated');
select is(has_table_privilege('service_role', 'public.default_privileges_probe',
    'select') and not has_table_privilege('service_role',
    'public.default_privileges_probe', 'insert')
    and not has_table_privilege('service_role',
    'public.default_privileges_probe', 'update')
    and not has_table_privilege('service_role',
    'public.default_privileges_probe', 'delete'), true,
  'tabela nova nasce somente leitura para o servidor (077)');
select is(has_sequence_privilege('anon', 'public.default_privileges_probe_seq',
    'usage,select,update'), false,
  'sequencia nova sem concessao para anon');
select is(has_sequence_privilege('authenticated',
    'public.default_privileges_probe_seq', 'usage,select,update'), false,
  'sequencia nova sem concessao para authenticated');
select is(has_function_privilege('anon',
    'public.default_privileges_probe_fn()', 'execute'), false,
  'funcao nova sem execute para anon');
select is(has_function_privilege('authenticated',
    'public.default_privileges_probe_fn()', 'execute'), false,
  'funcao nova sem execute para authenticated');
select is(has_function_privilege('service_role',
    'public.default_privileges_probe_fn()', 'execute'), true,
  'funcao nova mantem execute do servidor');
select is((
    select count(*)::integer from pg_default_acl
    where defaclnamespace = 'public'::regnamespace
      and pg_get_userbyid(defaclrole) = 'postgres'
      and (defaclacl::text like '%anon=%'
        or defaclacl::text like '%authenticated=%')
  ), 0, 'padrao do schema public sem anon/authenticated para a role das migracoes');
select ok(has_table_privilege('authenticated', 'public.barbershops', 'select')
    or has_table_privilege('anon', 'public.barbershops', 'select')
    or has_table_privilege('service_role', 'public.barbershops', 'select'),
  'objeto existente nao perde as permissoes atuais');

select * from finish();
rollback;
