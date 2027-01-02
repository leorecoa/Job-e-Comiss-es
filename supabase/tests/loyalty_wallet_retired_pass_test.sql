-- Migração 078: link novo de selos registra o passe aposentado da
-- Google Wallet e a confirmação de inativação é da própria barbearia.
-- Fixtures transacionais com barbearia, assinatura e dono próprios.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.retired_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0078-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.retired_id(1), 'Wallet fixture', 'wallet-fixture-078', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.retired_id(2), 'Wallet outra', 'wallet-outra-078', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
-- Fidelidade/Wallet são recursos do Equipe em diante (082).
insert into public.tenant_subscriptions(
  barbershop_id, plan_code, status,
  current_period_started_at, current_period_ends_at)
values (pg_temp.retired_id(1), 'equipe', 'active', now(), now() + interval '30 days'),
       (pg_temp.retired_id(2), 'equipe', 'active', now(), now() + interval '30 days');
insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  (pg_temp.retired_id(11), 'authenticated', 'authenticated', 'dono-wallet@example.test', now(), now()),
  (pg_temp.retired_id(12), 'authenticated', 'authenticated', 'dono-outra@example.test', now(), now());
insert into public.profiles (id, display_name, role, active, barbershop_id, barber_id)
values
  (pg_temp.retired_id(11), 'Dono Wallet', 'owner', true, pg_temp.retired_id(1), null),
  (pg_temp.retired_id(12), 'Dono Outra', 'owner', true, pg_temp.retired_id(2), null);

-- Privilégios: leitura da equipe, nenhuma escrita direta.
select ok(has_table_privilege('authenticated', 'public.loyalty_wallet_retired_passes', 'SELECT')
  and not has_table_privilege('authenticated', 'public.loyalty_wallet_retired_passes', 'INSERT')
  and not has_table_privilege('authenticated', 'public.loyalty_wallet_retired_passes', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.loyalty_wallet_retired_passes', 'DELETE'),
  'equipe le historico sem escrever direto');
select ok(not has_table_privilege('anon', 'public.loyalty_wallet_retired_passes', 'SELECT'),
  'visitante nao le historico de passes');
select ok(has_table_privilege('service_role', 'public.loyalty_wallet_retired_passes', 'SELECT')
  and not has_table_privilege('service_role', 'public.loyalty_wallet_retired_passes', 'INSERT')
  and not has_table_privilege('service_role', 'public.loyalty_wallet_retired_passes', 'UPDATE'),
  'credencial de servidor somente leitura no historico');
select ok(has_function_privilege('authenticated',
    'public.mark_loyalty_wallet_retired_inactivated(uuid)', 'EXECUTE')
  and not has_function_privilege('anon',
    'public.mark_loyalty_wallet_retired_inactivated(uuid)', 'EXECUTE')
  and not has_function_privilege('service_role',
    'public.mark_loyalty_wallet_retired_inactivated(uuid)', 'EXECUTE'),
  'confirmacao executavel somente pela equipe autenticada');

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0078-0000-4000-8000-000000000011","role":"authenticated"}';

-- Criação não aposenta passe nenhum.
select set_config('test.retired_create', public.ensure_loyalty_card(
  'Cliente Wallet', '81999990001', repeat('a', 64), false)::text, true);
select is((current_setting('test.retired_create')::jsonb ->> 'retiredWalletPass')::boolean,
  false, 'criacao nao aposenta passe');
select is((select count(*) from public.loyalty_wallet_retired_passes), 0::bigint,
  'historico vazio apos criacao');

-- Sem confirmação, telefone existente não troca nem aposenta.
select throws_ok(
  $$select public.ensure_loyalty_card('Cliente Wallet', '81999990001', repeat('b', 64), false)$$,
  'P0001', 'LOYALTY_CARD_EXISTS', 'sem confirmacao nada muda');

-- Rotação confirmada registra o resumo anterior como pendente.
select set_config('test.retired_rotate', public.ensure_loyalty_card(
  'Cliente Wallet', '81999990001', repeat('b', 64), true)::text, true);
select is((current_setting('test.retired_rotate')::jsonb ->> 'retiredWalletPass')::boolean,
  true, 'rotacao declara passe aposentado');
select is((select count(*) from public.loyalty_wallet_retired_passes
  where public_token_hash = repeat('a', 64) and inactivated_at is null),
  1::bigint, 'resumo anterior pendente de inativacao');
select is((select public_token_hash from public.loyalty_cards
  where client_phone_digits = '81999990001'),
  repeat('b', 64), 'cartao passa a valer pelo resumo novo');

-- Segunda rotação aposenta também o segundo resumo, sem duplicar.
select set_config('test.retired_rotate2', public.ensure_loyalty_card(
  'Cliente Wallet', '81999990001', repeat('c', 64), true)::text, true);
select is((select count(*) from public.loyalty_wallet_retired_passes
  where inactivated_at is null), 2::bigint, 'duas rotacoes, dois pendentes');

-- Confirmação marca uma vez e repetir não muda o instante.
select set_config('test.retired_first_id',
  (select id::text from public.loyalty_wallet_retired_passes
   where public_token_hash = repeat('a', 64)), true);
select set_config('test.retired_mark', public.mark_loyalty_wallet_retired_inactivated(
  current_setting('test.retired_first_id')::uuid)::text, true);
select set_config('test.retired_marked_at',
  (select inactivated_at::text from public.loyalty_wallet_retired_passes
   where public_token_hash = repeat('a', 64)), true);
select set_config('test.retired_mark2', public.mark_loyalty_wallet_retired_inactivated(
  current_setting('test.retired_first_id')::uuid)::text, true);
select is((select inactivated_at::text from public.loyalty_wallet_retired_passes
  where public_token_hash = repeat('a', 64)),
  current_setting('test.retired_marked_at'), 'confirmacao repetida e idempotente');

reset role;
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"eeee0078-0000-4000-8000-000000000012","role":"authenticated"}';

-- Outra barbearia não lê nem confirma passe alheio.
select is((select count(*) from public.loyalty_wallet_retired_passes), 0::bigint,
  'outra barbearia nao le historico alheio');
select throws_ok(
  format($$select public.mark_loyalty_wallet_retired_inactivated(%L::uuid)$$,
    current_setting('test.retired_first_id')),
  'P0001', 'LOYALTY_CARD_NOT_FOUND', 'outra barbearia nao confirma passe alheio');

reset role;
select * from finish();
rollback;
