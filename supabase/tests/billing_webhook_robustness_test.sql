-- Fase 2: robustez do webhook Asaas (migração 046).
-- Rodar manualmente contra banco local descartável com migrações 001-046.
-- Cobre: evento antes da gravação (pendente + reaplicação no upsert),
-- reenvio de pendente/legado, eventos fora de ordem sem regredir estado,
-- PAYMENT_DELETED sem cancelar, reativação após tolerância e isolamento
-- entre barbearias (contexto do dono e externalReference divergente).
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
create function pg_temp.billing46_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0046-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into public.barbershops(id,name,slug)
select pg_temp.billing46_id(n),'Billing fase 2 fixture','billing-046-'||n
from generate_series(1,4) n;
insert into auth.users(id,aud,role,email) values
  (pg_temp.billing46_id(11),'authenticated','authenticated','dono-046-a@example.test'),
  (pg_temp.billing46_id(12),'authenticated','authenticated','dono-046-b@example.test');
insert into public.profiles(id,display_name,role,active,barbershop_id) values
  (pg_temp.billing46_id(11),'Dono 046 A','owner',true,pg_temp.billing46_id(1)),
  (pg_temp.billing46_id(12),'Dono 046 B','owner',true,pg_temp.billing46_id(2));

-- 1-4: webhook pago chega ANTES de a assinatura ser gravada: fica pendente
-- (não é consumido) e o upsert reaplica, ativando sem reenvio manual.
select is((public.billing_apply_webhook_event(
  'evt_046_pend_paid','PAYMENT_CONFIRMED','sub_046a',pg_temp.billing46_id(1)::text,
  (now()+interval '14 days')::date,'pay_046a',5990)->>'result'),'pending_unknown_subscription',
  'evento antes da gravação fica pendente, não ignorado para sempre');
select is((public.billing_upsert_subscription(
  pg_temp.billing46_id(1),'essencial','trialing',now(),now()+interval '14 days',
  null,null,'pix','cus_046a','sub_046a')->>'status'),'active',
  'upsert reaplica o pendente e a assinatura nasce ativa');
select is((select result from public.billing_webhook_events
  where event_id='evt_046_pend_paid'),'processed',
  'pendente reaplicado vira processed no registro');
select is((public.billing_apply_webhook_event(
  'evt_046_pend_paid','PAYMENT_CONFIRMED','sub_046a',pg_temp.billing46_id(1)::text,
  (now()+interval '14 days')::date,'pay_046a',5990)->>'result'),'duplicate',
  'reenvio de resultado final continua duplicado sem efeito');

-- 5-8: fora de ordem não regride; excluir cobrança não cancela assinatura.
select is((public.billing_apply_webhook_event(
  'evt_046_overdue_old','PAYMENT_OVERDUE','sub_046a',pg_temp.billing46_id(1)::text,
  (now()+interval '14 days')::date)->>'result'),'ignored_stale_event',
  'vencimento antigo com período já pago é evento velho');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(1)),'active',
  'vencimento antigo não rebaixa quem já pagou');
select is((public.billing_apply_webhook_event(
  'evt_046_pay_deleted','PAYMENT_DELETED','sub_046a',pg_temp.billing46_id(1)::text,
  (now()+interval '14 days')::date)->>'result'),'processed_noop',
  'PAYMENT_DELETED é registrado sem efeito');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(1)),'active',
  'excluir uma cobrança não cancela a assinatura');

-- 9-12: vencimento do ciclo atual entra em tolerância; pagar reativa.
select is((public.billing_apply_webhook_event(
  'evt_046_overdue_now','PAYMENT_OVERDUE','sub_046a',pg_temp.billing46_id(1)::text,
  (select current_period_ends_at::date from public.tenant_subscriptions
    where barbershop_id=pg_temp.billing46_id(1)))->>'result'),'processed',
  'vencimento do ciclo atual processa');
select ok((select status='past_due' and grace_until > current_period_ends_at
  from public.tenant_subscriptions where barbershop_id=pg_temp.billing46_id(1)),
  'vencido vira past_due com tolerância após o fim do período');
select is((public.billing_apply_webhook_event(
  'evt_046_reactivate','PAYMENT_CONFIRMED','sub_046a',pg_temp.billing46_id(1)::text,
  (select current_period_ends_at::date from public.tenant_subscriptions
    where barbershop_id=pg_temp.billing46_id(1)),'pay_046r',5990)->>'result'),'processed',
  'pagamento na tolerância processa');
select ok((select status='active' and grace_until is null
  from public.tenant_subscriptions where barbershop_id=pg_temp.billing46_id(1)),
  'pagamento reativa e limpa a tolerância');

-- 13-15: linha legada ignored_unknown_subscription (pré-046) reprocessa no
-- reenvio em vez de virar duplicado.
select is((public.billing_upsert_subscription(
  pg_temp.billing46_id(2),'essencial','trialing',now(),now()+interval '14 days',
  null,null,'credit_card','cus_046b','sub_046b')->>'status'),'trialing',
  'segunda barbearia assina em teste (cartão)');
insert into public.billing_webhook_events(event_id,event_type,asaas_subscription_id,result)
values('evt_046_legacy','PAYMENT_CONFIRMED','sub_046b','ignored_unknown_subscription');
select is((public.billing_apply_webhook_event(
  'evt_046_legacy','PAYMENT_CONFIRMED','sub_046b',pg_temp.billing46_id(2)::text,
  (now()+interval '14 days')::date,'pay_046b',5990)->>'result'),'processed',
  'ignorado legado reprocessa no reenvio');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(2)),'active',
  'reprocessamento legado ativa a assinatura certa');

-- 16-18: desconhecido de verdade fica pendente e conta tentativas (alerta),
-- sem ser consumido como duplicado.
select is((public.billing_apply_webhook_event(
  'evt_046_foreign','PAYMENT_CONFIRMED','sub_046x',null,now()::date)->>'result'),
  'pending_unknown_subscription','assinatura desconhecida fica pendente');
select is((public.billing_apply_webhook_event(
  'evt_046_foreign','PAYMENT_CONFIRMED','sub_046x',null,now()::date)->>'result'),
  'pending_unknown_subscription','reenvio de pendente reprocessa, não duplica');
select is((select attempts from public.billing_webhook_events
  where event_id='evt_046_foreign'),2,'tentativas do pendente são contadas');

-- 19-20: evento de assinatura antiga após reassinar não cancela a vigente.
select is((public.billing_apply_webhook_event(
  'evt_046_old_deleted','SUBSCRIPTION_DELETED','sub_046_old',
  pg_temp.billing46_id(1)::text,null)->>'result'),'ignored_stale_event',
  'exclusão de assinatura antiga é evento velho');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(1)),'active',
  'assinatura vigente não é cancelada por evento antigo');

-- 21-24: pagamento de ciclo antigo não quita tolerância de ciclo mais novo.
select is((public.billing_upsert_subscription(
  pg_temp.billing46_id(3),'essencial','pending',null,null,
  null,null,'pix','cus_046c','sub_046c')->>'status'),'pending',
  'terceira barbearia aguarda pagamento');
select is((public.billing_apply_webhook_event(
  'evt_046_overdue_new','PAYMENT_OVERDUE','sub_046c',pg_temp.billing46_id(3)::text,
  (now()+interval '60 days')::date)->>'result'),'processed',
  'vencimento de ciclo mais novo processa');
select is((public.billing_apply_webhook_event(
  'evt_046_paid_old','PAYMENT_CONFIRMED','sub_046c',pg_temp.billing46_id(3)::text,
  now()::date,'pay_046old',5990)->>'result'),'ignored_stale_event',
  'pagamento de ciclo antigo não libera ciclo mais novo vencido');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(3)),'past_due',
  'tolerância do ciclo mais novo é mantida');

-- 25-28: isolamento — cada dono só enxerga a própria assinatura e
-- externalReference de outra barbearia nunca aplica.
select is((public.billing_owner_context(pg_temp.billing46_id(11))
    ->'subscription'->>'asaas_subscription_id'),'sub_046a',
  'dono A só vê a assinatura da barbearia A');
select is((public.billing_owner_context(pg_temp.billing46_id(12))
    ->'subscription'->>'asaas_subscription_id'),'sub_046b',
  'dono B só vê a assinatura da barbearia B');
select is((public.billing_apply_webhook_event(
  'evt_046_mismatch','PAYMENT_CONFIRMED','sub_046a',pg_temp.billing46_id(2)::text,
  now()::date)->>'result'),'ignored_tenant_mismatch',
  'externalReference de outra barbearia nunca aplica');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(1)),'active',
  'evento divergente não altera a assinatura alvo');

-- 29-30: ACL continua só do servidor.
select ok(has_function_privilege('service_role',
    'public.billing_apply_webhook_event(text,text,text,text,date,text,integer)','EXECUTE')
  and not has_function_privilege('authenticated',
    'public.billing_apply_webhook_event(text,text,text,text,date,text,integer)','EXECUTE')
  and not has_function_privilege('anon',
    'public.billing_upsert_subscription(uuid,text,text,timestamptz,timestamptz,timestamptz,timestamptz,text,text,text,text,integer,boolean)','EXECUTE'),
  'RPCs de cobrança continuam só do servidor (service_role)');
select ok((select relrowsecurity from pg_class
  where oid='public.billing_webhook_events'::regclass)
  and not has_table_privilege('authenticated','public.billing_webhook_events','SELECT,INSERT,UPDATE,DELETE')
  and not has_table_privilege('service_role','public.billing_webhook_events','SELECT,INSERT,UPDATE,DELETE'),
  'eventos de webhook: RLS ligada e sem CRUD direto');

-- 31-33: vencimento durante teste ainda vigente é evento velho.
select is((public.billing_upsert_subscription(
  pg_temp.billing46_id(4),'essencial','trialing',now(),now()+interval '14 days',
  null,null,'pix','cus_046d','sub_046d')->>'status'),'trialing',
  'quarta barbearia entra em teste');
select is((public.billing_apply_webhook_event(
  'evt_046_overdue_trial','PAYMENT_OVERDUE','sub_046d',pg_temp.billing46_id(4)::text,
  (now()+interval '7 days')::date)->>'result'),'ignored_stale_event',
  'vencimento antes do fim do teste é evento velho');
select is((select status from public.tenant_subscriptions
  where barbershop_id=pg_temp.billing46_id(4)),'trialing',
  'teste vigente não é rebaixado por vencimento antigo');

select * from finish();
rollback;
