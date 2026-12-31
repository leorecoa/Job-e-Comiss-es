-- Fase 3: Super Admin global (migração 047).
-- Rodar manualmente contra banco local descartável com migrações 001-047.
-- Cobre: permissão (não-admin null/false, admin visão global), auditoria
-- de leitura e de tentativa negada, tabelas/RPCs fechadas para o
-- navegador e isolamento (dono comum não lê o agregado).
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);
create function pg_temp.admin47_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0047-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into auth.users(id,aud,role,email) values
  (pg_temp.admin47_id(1),'authenticated','authenticated','super@example.test'),
  (pg_temp.admin47_id(2),'authenticated','authenticated','dono@example.test'),
  (pg_temp.admin47_id(3),'authenticated','authenticated','outro-dono@example.test');
insert into public.barbershops(id,name,slug) values
  (pg_temp.admin47_id(11),'Barbearia Admin A','admin-047-a'),
  (pg_temp.admin47_id(12),'Barbearia Admin B','admin-047-b');
insert into public.profiles(id,display_name,role,active,barbershop_id) values
  (pg_temp.admin47_id(2),'Dono A','owner',true,pg_temp.admin47_id(11)),
  (pg_temp.admin47_id(3),'Dono B','owner',true,pg_temp.admin47_id(12));
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,current_period_ends_at)
values (pg_temp.admin47_id(11),'essencial','active',now(),now()+interval '30 days');

-- 1-3: sem concessão, ninguém é super admin (nem dono de barbearia).
select is(public.platform_admin_check(pg_temp.admin47_id(1)), false,
  'usuário sem concessão não é super admin');
select is(public.platform_admin_check(pg_temp.admin47_id(2)), false,
  'dono de barbearia não vira super admin pelo papel owner');
select is(public.platform_admin_overview(pg_temp.admin47_id(2)), null::jsonb,
  'dono comum não recebe a visão global (isolamento)');

-- 4-5: tentativa negada fica auditada.
select is((select count(*)::integer from public.platform_admin_audit_log
  where admin_user_id = pg_temp.admin47_id(2) and action = 'overview_denied'), 1,
  'tentativa negada registrada na auditoria');
select is((select admin_email from public.platform_admin_audit_log
  where admin_user_id = pg_temp.admin47_id(2) and action = 'overview_denied'),
  'dono@example.test', 'auditoria guarda o e-mail de quem tentou');

-- 6-11: concessão manual libera a visão global completa.
insert into public.platform_admins(user_id,note)
values (pg_temp.admin47_id(1),'dono do SaaS (teste)');
select is(public.platform_admin_check(pg_temp.admin47_id(1)), true,
  'concessão manual torna super admin');
select is(jsonb_array_length(
  public.platform_admin_overview(pg_temp.admin47_id(1)) -> 'barbershops'),
  (select count(*)::integer from public.barbershops),
  'visão global lista todas as barbearias');
select is((public.platform_admin_overview(pg_temp.admin47_id(1), 'norte')
  -> 'admin' ->> 'email'), 'super@example.test',
  'visão identifica o administrador da sessão');
select ok((public.platform_admin_overview(pg_temp.admin47_id(1))
  -> 'barbershops' -> 0 -> 'subscription') is not null
  or (public.platform_admin_overview(pg_temp.admin47_id(1))
  -> 'barbershops' -> 1 -> 'subscription') is not null,
  'assinatura existente aparece na visão');
select ok(jsonb_array_length(
  public.platform_admin_overview(pg_temp.admin47_id(1)) -> 'plans') >= 2,
  'planos com limites aparecem na visão');
select ok((select count(*) from public.platform_admin_audit_log
  where admin_user_id = pg_temp.admin47_id(1)
    and action in ('overview_viewed','overview_searched')) >= 3,
  'leituras do painel ficam auditadas');

-- 12: busca auditada guarda só o tamanho do termo, nunca o termo.
select ok(not exists (
  select 1 from public.platform_admin_audit_log
  where metadata::text like '%norte%'),
  'auditoria não guarda o termo de busca');

-- 13-18: tabelas e RPCs fechadas para navegador e para service_role direto.
select ok(not has_table_privilege('anon','public.platform_admins','SELECT'),
  'anon não lê platform_admins');
select ok(not has_table_privilege('authenticated','public.platform_admins','SELECT,INSERT,UPDATE,DELETE'),
  'authenticated não lê nem concede super admin');
select ok(not has_table_privilege('authenticated','public.platform_admin_audit_log','SELECT,INSERT'),
  'authenticated não lê nem forja auditoria');
select ok(not has_table_privilege('service_role','public.platform_admins','SELECT,INSERT'),
  'service_role não acessa a tabela direto, só pela RPC');
select ok(not has_function_privilege('authenticated',
  'public.platform_admin_overview(uuid,text)','EXECUTE'),
  'authenticated não executa a visão global');
select ok(has_function_privilege('service_role',
  'public.platform_admin_overview(uuid,text)','EXECUTE'),
  'service_role (servidor) executa a visão global');

select * from finish();
rollback;
