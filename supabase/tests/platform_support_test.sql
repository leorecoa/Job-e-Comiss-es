-- Fase 4: módulo de suporte (migração 048).
-- Rodar manualmente contra banco local descartável com migrações 001-048.
-- Cobre: papéis distintos (super_admin/support/owner), suporte fora do
-- painel financeiro, consulta sem valores, observação, reenvio de
-- convite, desbloqueio operacional com motivo e limite do plano,
-- isolamento entre barbearias, auditoria de tudo e tabelas/RPCs
-- fechadas para o navegador. Nenhuma RPC financeira/de exclusão/
-- de privilégio existe para o suporte.
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);
create function pg_temp.sup48_id(n integer) returns uuid language sql immutable as $$
  select ('eeee0048-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into auth.users(id,aud,role,email,email_confirmed_at) values
  (pg_temp.sup48_id(1),'authenticated','authenticated','super48@example.test',now()),
  (pg_temp.sup48_id(2),'authenticated','authenticated','suporte48@example.test',now()),
  (pg_temp.sup48_id(3),'authenticated','authenticated','dono48@example.test',now()),
  (pg_temp.sup48_id(4),'authenticated','authenticated','outro48@example.test',now());
insert into public.barbershops(id,name,slug,active) values
  (pg_temp.sup48_id(11),'Barbearia Suporte A','suporte-048-a',false),
  (pg_temp.sup48_id(12),'Barbearia Suporte B','suporte-048-b',true);
insert into public.profiles(id,display_name,role,active,barbershop_id) values
  (pg_temp.sup48_id(3),'Dono A','owner',false,pg_temp.sup48_id(11)),
  (pg_temp.sup48_id(4),'Dono B','owner',false,pg_temp.sup48_id(12));
insert into public.barbers(id,name,active,barbershop_id) values
  (pg_temp.sup48_id(21),'Barbeiro Um',true,pg_temp.sup48_id(11)),
  (pg_temp.sup48_id(22),'Barbeiro Dois',false,pg_temp.sup48_id(11)),
  (pg_temp.sup48_id(23),'Barbeiro Três',false,pg_temp.sup48_id(11));
insert into public.tenant_subscriptions(
  barbershop_id,plan_code,status,current_period_started_at,current_period_ends_at)
values (pg_temp.sup48_id(11),'essencial','active',
  '2026-12-01T12:00:00Z','2027-01-01T12:00:00Z');
insert into public.team_invitations(
  id,barbershop_id,barber_id,recipient_email,token_hash,created_by,
  created_at,expires_at)
values (pg_temp.sup48_id(31),pg_temp.sup48_id(11),pg_temp.sup48_id(21),
  'barbeiro48@example.test',extensions.digest('token-antigo-48','sha256'),
  pg_temp.sup48_id(3),now() - interval '72 hours',now() - interval '24 hours');
insert into public.team_invitations(
  id,barbershop_id,barber_id,recipient_email,token_hash,created_by,
  created_at,expires_at,accepted_at,accepted_by)
values (pg_temp.sup48_id(32),pg_temp.sup48_id(11),pg_temp.sup48_id(23),
  'aceito48@example.test',extensions.digest('token-aceito-48','sha256'),
  pg_temp.sup48_id(3),now() - interval '2 hours',now() + interval '46 hours',
  now() - interval '1 hour',pg_temp.sup48_id(3));

-- Concessão manual: super admin (papel padrão) e suporte.
insert into public.platform_admins(user_id,note)
values (pg_temp.sup48_id(1),'dono do SaaS (teste)');
insert into public.platform_admins(user_id,role,note)
values (pg_temp.sup48_id(2),'support','suporte (teste)');

-- 1-5: papéis distintos; suporte fora do painel financeiro da fase 3.
select is(public.platform_staff_role(pg_temp.sup48_id(1)), 'super_admin',
  'concessão sem papel vira super_admin');
select is(public.platform_staff_role(pg_temp.sup48_id(2)), 'support',
  'suporte tem papel próprio');
select is(public.platform_staff_role(pg_temp.sup48_id(3)), null::text,
  'proprietário não tem papel de plataforma');
select is(public.platform_admin_check(pg_temp.sup48_id(2)), false,
  'suporte não é super admin');
select is(public.platform_admin_overview(pg_temp.sup48_id(2)), null::jsonb,
  'suporte não recebe a visão global financeira (MRR/pagamentos)');

-- 6-9: proprietário comum negado em tudo, com auditoria.
select is(public.platform_support_overview(pg_temp.sup48_id(3)) ->> 'status',
  'forbidden', 'proprietário não lista barbearias no suporte');
select is(public.platform_support_barbershop(
  pg_temp.sup48_id(3), pg_temp.sup48_id(11)) ->> 'status',
  'forbidden', 'proprietário não abre detalhe de suporte');
select is(public.platform_support_add_note(
  pg_temp.sup48_id(3), pg_temp.sup48_id(11), 'tentativa') ->> 'status',
  'forbidden', 'proprietário não grava observação interna');
select ok((select count(*) from public.platform_admin_audit_log
  where admin_user_id = pg_temp.sup48_id(3) and action = 'support_denied') >= 3,
  'tentativas negadas ficam auditadas');

-- 10-13: suporte consulta sem financeiro nem dado de cliente.
select is(public.platform_support_overview(pg_temp.sup48_id(2)) ->> 'status',
  'ok', 'suporte lista barbearias');
select is(jsonb_array_length(
  public.platform_support_overview(pg_temp.sup48_id(2)) -> 'barbershops'),
  (select count(*)::integer from public.barbershops),
  'lista traz todas as barbearias para atendimento');
select ok(position('price' in
  public.platform_support_overview(pg_temp.sup48_id(2))::text) = 0,
  'visão de suporte não traz preço');
select is(public.platform_support_barbershop(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11)) -> 'barbershop' ->> 'name',
  'Barbearia Suporte A', 'suporte abre o detalhe da barbearia');

-- 14-16: observação interna auditada, sem o texto na trilha.
select is(public.platform_support_add_note(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11),
  'Cliente ligou sobre o acesso.') ->> 'status',
  'ok', 'suporte registra observação interna');
select is((select count(*)::integer from public.platform_support_notes
  where barbershop_id = pg_temp.sup48_id(11)), 1,
  'observação gravada no histórico de atendimento');
select ok(not exists (select 1 from public.platform_admin_audit_log
  where action = 'support_note_added'
    and metadata::text like '%Cliente ligou%'),
  'auditoria da observação não guarda o texto');

-- 17-20: reenvio de convite expirado; aceito não reenvia.
select is(public.platform_support_resend_invitation(
  pg_temp.sup48_id(2), pg_temp.sup48_id(31)) ->> 'status',
  'ok', 'suporte reenvia convite expirado');
select ok((select revoked_at is not null from public.team_invitations
  where id = pg_temp.sup48_id(31)), 'convite anterior foi revogado');
select ok(exists (select 1 from public.team_invitations
  where barber_id = pg_temp.sup48_id(21) and accepted_at is null
    and revoked_at is null and expires_at > now() and created_by is null),
  'convite novo pendente, sem perfil de barbearia do suporte');
select is(public.platform_support_resend_invitation(
  pg_temp.sup48_id(2), pg_temp.sup48_id(32)) ->> 'reason',
  'already_accepted', 'convite já aceito não é reenviado');

-- 21-27: desbloqueio operacional com motivo, isolamento e limite do plano.
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'barbershop',
  pg_temp.sup48_id(11), 'Reativar a pedido do proprietário') ->> 'status',
  'ok', 'suporte reativa barbearia inativa');
select is((select active from public.barbershops
  where id = pg_temp.sup48_id(11)), true, 'barbearia voltou a ficar ativa');
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'profile',
  pg_temp.sup48_id(3), 'Perfil desativado por engano') ->> 'status',
  'ok', 'suporte reativa perfil do proprietário');
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'profile',
  pg_temp.sup48_id(4), 'Tentativa cruzada') ->> 'status',
  'not_found', 'perfil de outra barbearia é não encontrado (isolamento)');
select is((select active from public.profiles
  where id = pg_temp.sup48_id(4)), false,
  'perfil da outra barbearia não foi alterado');
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'barber',
  pg_temp.sup48_id(22), 'Barbeiro voltou das férias') ->> 'status',
  'ok', 'suporte reativa barbeiro dentro do limite do plano');
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'barber',
  pg_temp.sup48_id(23), 'Mais um barbeiro') ->> 'reason',
  'plan_barber_limit', 'reativar além do limite do plano é recusado');

-- 28-29: sem motivo não desbloqueia; assinatura intacta (sem financeiro).
select is(public.platform_support_unblock(
  pg_temp.sup48_id(2), pg_temp.sup48_id(11), 'barber',
  pg_temp.sup48_id(23), '') ->> 'status',
  'invalid', 'desbloqueio sem motivo é recusado');
select ok(exists (select 1 from public.tenant_subscriptions
  where barbershop_id = pg_temp.sup48_id(11) and status = 'active'
    and plan_code = 'essencial'
    and current_period_ends_at = '2027-01-01T12:00:00Z'),
  'assinatura não foi alterada pelo suporte');

-- 30: histórico de ações do atendimento.
select ok((select count(*) from public.platform_admin_audit_log
  where admin_user_id = pg_temp.sup48_id(2)
    and action in ('support_viewed','support_shop_viewed','support_note_added',
      'support_invite_resent','support_access_unblocked')) >= 7,
  'leituras e ações do suporte ficam auditadas');

-- 31-34: tabelas e RPCs fechadas para o navegador.
select ok(not has_table_privilege('authenticated',
  'public.platform_support_notes','SELECT,INSERT,UPDATE,DELETE'),
  'authenticated não lê nem grava observações direto');
select ok(not has_table_privilege('authenticated',
  'public.platform_admins','INSERT,UPDATE,DELETE'),
  'ninguém concede privilégio pelo navegador');
select ok(not has_function_privilege('authenticated',
  'public.platform_support_unblock(uuid,uuid,text,uuid,text)','EXECUTE'),
  'authenticated não executa desbloqueio');
select ok(has_function_privilege('service_role',
  'public.platform_support_overview(uuid,text)','EXECUTE')
  and not has_function_privilege('service_role',
  'public.platform_admin_overview_impl(uuid,text)','EXECUTE'),
  'servidor executa suporte; implementação interna do admin fechada');

select * from finish();
rollback;
