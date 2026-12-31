-- Etapa E2: integração Asaas preparada (RPCs service_role + webhook idempotente).
-- Rodar manualmente contra banco local descartável com migrações 001-044.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
create function pg_temp.billing44_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0044-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into public.barbershops(id,name,slug)
select pg_temp.billing44_id(n),'Billing E2 fixture','billing-044-'||n
from generate_series(1,3) n;
insert into auth.users(id,aud,role,email) values(pg_temp.billing44_id(11),'authenticated','authenticated','dono-e2@example.test');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status) values(pg_temp.billing44_id(1),'equipe','active');
insert into public.profiles(id,display_name,role,active,barbershop_id)
values(pg_temp.billing44_id(11),'Dono E2','owner',true,pg_temp.billing44_id(1));
insert into public.barbers(name,active,barbershop_id)
select 'Barbeiro '||n,true,pg_temp.billing44_id(1) from generate_series(1,3) n;
delete from public.tenant_subscriptions where barbershop_id=pg_temp.billing44_id(1);

-- Contexto do dono e plano vêm do banco; desconhecido retorna nulo.
select is((public.billing_owner_context(pg_temp.billing44_id(11))->>'active_barbers'),'3',
  'contexto do dono conta barbeiros ativos do tenant');
select is(public.billing_owner_context(pg_temp.billing44_id(99)),null::jsonb,
  'usuário sem perfil de dono não tem contexto');
select is((public.billing_get_plan('essencial')->>'price_cents'),'4990',
  'preço do plano vem de commercial_plans');
select is(public.billing_get_plan('plano_inexistente'),null::jsonb,
  'plano inexistente retorna nulo');

-- Limite de barbeiros validado no banco (3 ativos > Essencial 2).
select throws_ok($$select public.billing_upsert_subscription(
  pg_temp.billing44_id(1),'essencial','trialing',now(),now()+interval '14 days',
  null,null,'pix','cus_044','sub_044')$$,
  'P0001','BILLING_BARBER_LIMIT_EXCEEDED','limite de barbeiros do plano é imposto no banco');
select is((public.billing_upsert_subscription(
  pg_temp.billing44_id(1),'equipe','trialing',now(),now()+interval '14 days',
  null,null,'pix','cus_044','sub_044')->>'status'),'trialing',
  'assinatura dentro do limite é gravada em teste');

-- Webhook: pago ativa com novo período; repetido não reaplica.
select is((public.billing_apply_webhook_event(
  'evt_044_paid','PAYMENT_CONFIRMED','sub_044',pg_temp.billing44_id(1)::text,
  (now()+interval '14 days')::date,'pay_044',7990)->>'result'),'processed','pagamento confirmado processa');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing44_id(1)),'active','pago vira active');
select ok((select current_period_ends_at > current_period_started_at + interval '27 days'
  from public.tenant_subscriptions where barbershop_id=pg_temp.billing44_id(1)),
  'pago abre novo período mensal');
select is((public.billing_apply_webhook_event(
  'evt_044_paid','PAYMENT_CONFIRMED','sub_044',pg_temp.billing44_id(1)::text,
  (now()+interval '14 days')::date,'pay_044',7990)->>'result'),'duplicate','evento repetido é duplicado sem efeito');
select is((public.billing_apply_webhook_event(
  'evt_044_received','PAYMENT_RECEIVED','sub_044',pg_temp.billing44_id(1)::text,
  (now()+interval '14 days')::date,'pay_044',7990)->>'result'),'processed_noop',
  'RECEIVED da mesma cobrança não estende o período de novo');

-- Vencido entra em tolerância de 3 dias; tenant divergente é ignorado.
select is((public.billing_apply_webhook_event(
  'evt_044_overdue','PAYMENT_OVERDUE','sub_044',pg_temp.billing44_id(1)::text,
  (select current_period_ends_at::date from public.tenant_subscriptions
    where barbershop_id=pg_temp.billing44_id(1)))->>'result'),'processed','vencido processa');
select is((select status||'/'||(grace_until::date - current_period_ends_at::date)::text
  from public.tenant_subscriptions where barbershop_id=pg_temp.billing44_id(1)),
  'past_due/3','vencido vira past_due com grace_until de +3 dias');
select is((public.billing_apply_webhook_event(
  'evt_044_mismatch','PAYMENT_CONFIRMED','sub_044',pg_temp.billing44_id(2)::text,
  now()::date)->>'result'),'ignored_tenant_mismatch',
  'externalReference de outro tenant nunca aplica');
select is((public.billing_apply_webhook_event(
  'evt_044_unknown','PAYMENT_CONFIRMED','sub_desconhecida',null,
  now()::date)->>'result'),'pending_unknown_subscription',
  'assinatura desconhecida fica pendente e registrada');

-- Excluído cancela com retenção de 30 dias; pagamento depois não ressuscita.
select is((public.billing_apply_webhook_event(
  'evt_044_deleted','SUBSCRIPTION_DELETED','sub_044',pg_temp.billing44_id(1)::text,
  null)->>'result'),'processed','assinatura excluída processa');
select is((select status||'/'||(data_retention_until::date - canceled_at::date)::text
  from public.tenant_subscriptions where barbershop_id=pg_temp.billing44_id(1)),
  'canceled/30','cancelado mantém dados por 30 dias');
select is((public.billing_apply_webhook_event(
  'evt_044_late_paid','PAYMENT_CONFIRMED','sub_044',pg_temp.billing44_id(1)::text,
  now()::date)->>'result'),'ignored_canceled','pagamento após cancelamento não ressuscita');

-- Cancelamento pelo dono é idempotente e exige assinatura existente.
select throws_ok($$select public.billing_cancel_subscription(pg_temp.billing44_id(3))$$,
  'P0001','BILLING_SUBSCRIPTION_NOT_FOUND','cancelar sem assinatura falha com código estável');

-- ACL: só service_role executa as RPCs; tabela de eventos fechada.
select ok(has_function_privilege('service_role',
    'public.billing_apply_webhook_event(text,text,text,text,date,text,integer)','EXECUTE')
  and not has_function_privilege('authenticated',
    'public.billing_apply_webhook_event(text,text,text,text,date,text,integer)','EXECUTE')
  and not has_function_privilege('anon',
    'public.billing_owner_context(uuid)','EXECUTE'),
  'RPCs de cobrança são só do servidor (service_role)');
select ok((select relrowsecurity from pg_class
  where oid='public.billing_webhook_events'::regclass)
  and not has_table_privilege('authenticated','public.billing_webhook_events','SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('service_role','public.billing_webhook_events','SELECT,INSERT,UPDATE,DELETE'),
  'eventos de webhook: RLS ligada e sem CRUD direto');

-- Grandfather preservado: barbearia sem assinatura continua unassigned.
select is(private.effective_subscription_status(null,null,null,null,null,now()),'unassigned',
  'sem assinatura continua grandfather');

select * from finish();
rollback;
