-- Etapa E1: fundação de cobrança. Fixtures e leituras com rollback.
-- Rodar manualmente contra banco local descartável com migrações 001-043.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);
create function pg_temp.billing_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0043-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into public.barbershops(id,name,slug)
select pg_temp.billing_id(n),'Billing fixture','billing-043-'||n
from generate_series(1,4) n;

-- Planos aprovados semeados pela migração.
select is((select price_cents::text||'/'||max_barbers::text||'/'||trial_days::text
  from public.commercial_plans where code='essencial'),'5990/2/14','Essencial R$ 59,90, 2 barbeiros, teste 14 dias');
select is((select price_cents::text||'/'||max_barbers::text||'/'||trial_days::text
  from public.commercial_plans where code='equipe'),'8990/5/0','Equipe R$ 89,90, 5 barbeiros, sem teste (teste só no Essencial)');

-- Estado efetivo calculado das datas (fronteiras [início, fim)).
select is(private.effective_subscription_status('trialing','2027-01-01Z','2027-01-15Z',null,null,'2027-01-10Z'),'trial','teste dentro da janela');
select is(private.effective_subscription_status('trialing','2027-01-01Z','2027-01-15Z',null,null,'2027-01-15Z'),'past_due','no vencimento entra na tolerância');
select is(private.effective_subscription_status('trialing','2027-01-01Z','2027-01-15Z',null,null,'2027-01-18Z'),'blocked','fim da tolerância bloqueia');
select is(private.effective_subscription_status('active',null,null,'2027-02-01Z',null,'2027-01-15Z'),'active','ativo dentro do período');
select is(private.effective_subscription_status('active',null,null,'2027-02-01Z',null,'2027-02-03Z'),'past_due','ativo vencido na tolerância');
select is(private.effective_subscription_status('active',null,null,'2027-02-01Z',null,'2027-02-04Z'),'blocked','ativo vencido após tolerância');
select is(private.effective_subscription_status('canceled',null,null,null,null,'2027-02-04Z'),'canceled','cancelado permanece cancelado');
select is(private.effective_subscription_status('paused',null,null,null,null,'2027-02-04Z'),'blocked','paused legado é bloqueio suave');
select is(private.effective_subscription_status('pending',null,null,null,null,'2027-02-04Z'),'pending','pending permanece pending');
select is(private.effective_subscription_status(null,null,null,null,null,'2027-02-04Z'),'unassigned','sem assinatura é grandfather');
select is(private.effective_subscription_status('past_due',null,null,'2027-02-01Z',null,'2027-02-04Z'),'blocked','past_due gravado após tolerância bloqueia');

-- Constraints de cobrança.
select throws_ok($$insert into public.tenant_subscriptions(barbershop_id,plan_code,status,payment_method)
  values(pg_temp.billing_id(3),'essencial','pending','boleto')$$,'23514',null,'método fora de pix/cartão é rejeitado');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,payment_method,asaas_subscription_id)
values(pg_temp.billing_id(3),'essencial','pending','pix','sub_dup_043');
select throws_ok($$insert into public.tenant_subscriptions(barbershop_id,plan_code,status,asaas_subscription_id)
  values(pg_temp.billing_id(4),'equipe','pending','sub_dup_043')$$,'23505',null,'asaas_subscription_id é único');
select throws_ok($$update public.tenant_subscriptions
  set canceled_at=now(), data_retention_until=now()-interval '1 day'
  where barbershop_id=pg_temp.billing_id(3)$$,'23514',null,'retenção anterior ao cancelamento é rejeitada');

-- RLS/ACL: tabelas fechadas, leitura só pela RPC do dono.
select ok((select bool_and(relrowsecurity) from pg_class
  where oid in ('public.commercial_plans'::regclass,'public.tenant_subscriptions'::regclass)),'RLS ligada nas tabelas comerciais');
select is((select count(*) from pg_policies where schemaname='public'
  and tablename in ('commercial_plans','tenant_subscriptions')),0::bigint,'sem políticas de CRUD direto');
select ok(not has_table_privilege('authenticated','public.tenant_subscriptions','SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('anon','public.tenant_subscriptions','SELECT,INSERT,UPDATE,DELETE'),
  'navegador sem acesso direto à assinatura');
select ok(has_function_privilege('authenticated','public.get_tenant_subscription_state()','EXECUTE'),
  'dono autenticado pode ler o estado da assinatura');
select ok(not has_function_privilege('anon','public.get_tenant_subscription_state()','EXECUTE')
  and not has_function_privilege('service_role','public.get_tenant_subscription_state()','EXECUTE'),
  'anon/service_role sem leitura da assinatura');

-- Resolver 040/042 herda tolerância e bloqueio suave.
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,current_period_started_at,current_period_ends_at)
values(pg_temp.billing_id(1),'essencial','active',now()-interval '31 days',now()-interval '1 day');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status,trial_started_at,trial_ends_at)
values(pg_temp.billing_id(2),'equipe','trialing',now()-interval '18 days',now()-interval '4 days');
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.billing_id(1))),'past_due','vencido há 1 dia está em tolerância');
select ok((select can_accept_public_booking from private.resolve_tenant_entitlements(pg_temp.billing_id(1))),'tolerância ainda aceita agendamento público');
select is((select commercial_condition from private.resolve_tenant_entitlements(pg_temp.billing_id(2))),'blocked','teste vencido há 4 dias está bloqueado');
select ok(not (select can_accept_public_booking from private.resolve_tenant_entitlements(pg_temp.billing_id(2))),'bloqueado não aceita agendamento público');

select * from finish();
rollback;
