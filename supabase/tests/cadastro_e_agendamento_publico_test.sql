-- Migração 067: cadastro e agendamento público. Fixtures transacionais.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

create function pg_temp.cadastro_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0067-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.cadastro_id(integer) to authenticated, service_role;

-- Barbearia válida e barbearia antiga com endereço curto (legado).
insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.cadastro_id(1), 'Cadastro fixture', 'cadastro-fixture-067', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
alter table public.barbershops disable trigger barbershops_text_limits_before;
insert into public.barbershops(id, name, slug) values
  (pg_temp.cadastro_id(2), 'Legado fixture', 'ab');
alter table public.barbershops enable trigger barbershops_text_limits_before;

insert into public.tenant_subscriptions(barbershop_id, plan_code, status)
values (pg_temp.cadastro_id(1), 'essencial', 'active');
insert into public.barbers(id, name, barbershop_id) values
  (pg_temp.cadastro_id(3), 'Barbeiro Fixture', pg_temp.cadastro_id(1));
insert into public.services(id, name, barbershop_id, price, duration_minutes, commission_rate) values
  (pg_temp.cadastro_id(4), 'Corte', pg_temp.cadastro_id(1), 50, 30, 40);
insert into auth.users(id, aud, role, email) values
  (pg_temp.cadastro_id(101), 'authenticated', 'authenticated', 'cadastro-owner@example.test'),
  (pg_temp.cadastro_id(102), 'authenticated', 'authenticated', 'legado-owner@example.test'),
  (pg_temp.cadastro_id(103), 'authenticated', 'authenticated', 'novo-owner@example.test');
insert into public.profiles(id, role, active, barbershop_id, barber_id) values
  (pg_temp.cadastro_id(101), 'owner', true, pg_temp.cadastro_id(1), null),
  (pg_temp.cadastro_id(102), 'owner', true, pg_temp.cadastro_id(2), null),
  (pg_temp.cadastro_id(103), 'owner', true, null, null)
on conflict (id) do update set role = excluded.role, active = excluded.active,
  barbershop_id = excluded.barbershop_id, barber_id = excluded.barber_id;

-- Visitante não enumera barbearias nem barbeiros.
select ok(not has_any_column_privilege('anon', 'public.barbershops', 'SELECT'),
  'anon sem leitura de colunas de barbearias');
select ok(not has_any_column_privilege('anon', 'public.barbers', 'SELECT'),
  'anon sem leitura de colunas de barbeiros');
select ok(not exists (
  select 1 from pg_policies
  where schemaname = 'public'
    and policyname in ('barbershops_public_read_active', 'barbers_public_read_active')),
  'politicas de leitura publica removidas');

-- Criação com endereço fora da faixa e textos longos é recusada.
select set_config('request.jwt.claim.sub', pg_temp.cadastro_id(103)::text, true);
set local role authenticated;
select throws_ok(
  $$select * from public.create_owner_barbershop('Nova', 'ab')$$,
  'P0001', 'OWNER_ONBOARDING_INVALID_INPUT', 'endereco com 2 caracteres recusado');
select throws_ok(
  format($$select * from public.create_owner_barbershop('Nova', %L)$$, repeat('a', 81)),
  'P0001', 'OWNER_ONBOARDING_INVALID_INPUT', 'endereco com 81 caracteres recusado');
select throws_ok(
  format($$select * from public.create_owner_barbershop(%L, 'nova-barbearia')$$, repeat('a', 121)),
  'P0001', 'OWNER_ONBOARDING_INVALID_INPUT', 'nome com 121 caracteres recusado');
select throws_ok(
  format($$select * from public.create_owner_barbershop('Nova', 'nova-barbearia', null, null, null, %L)$$, repeat('a', 1001)),
  'P0001', 'OWNER_ONBOARDING_INVALID_INPUT', 'descricao com 1001 caracteres recusada');

-- Endereço válido não muda pela correção; legado corrige uma vez.
select set_config('request.jwt.claim.sub', pg_temp.cadastro_id(101)::text, true);
select throws_ok(
  $$select public.correct_barbershop_slug('outro-endereco')$$,
  'P0001', 'BARBERSHOP_SLUG_CORRECTION_NOT_ALLOWED', 'endereco valido nao muda');
select set_config('request.jwt.claim.sub', pg_temp.cadastro_id(102)::text, true);
select throws_ok(
  $$select public.correct_barbershop_slug('cadastro-fixture-067')$$,
  'P0001', 'BARBERSHOP_SLUG_TAKEN', 'endereco em uso recusado na correcao');
select is(
  public.correct_barbershop_slug('legado-corrigido'),
  'legado-corrigido', 'legado curto corrigido pelo dono');
reset role;
select is(
  (select slug from public.barbershops where id = pg_temp.cadastro_id(2)),
  'legado-corrigido', 'correcao gravada sem apagar a barbearia');

-- Idempotência da criação pública: mesma chave e mesmos dados,
-- mesma reserva; mesma chave com dados diferentes, recusa.
set local role service_role;
select set_config('test.booking_start',
  ((date_trunc('day', now() at time zone 'UTC') + interval '2 days 10 hours') at time zone 'UTC')::text, true);
select set_config('test.first_booking', public.create_public_appointment(
  pg_temp.cadastro_id(1), pg_temp.cadastro_id(3), pg_temp.cadastro_id(4),
  'Cliente Fixture', '81999991234',
  current_setting('test.booking_start')::timestamptz,
  current_setting('test.booking_start')::timestamptz + interval '30 minutes',
  null, pg_temp.cadastro_id(201))::text, true);
select is(
  public.create_public_appointment(
    pg_temp.cadastro_id(1), pg_temp.cadastro_id(3), pg_temp.cadastro_id(4),
    'Cliente Fixture', '81999991234',
    current_setting('test.booking_start')::timestamptz,
    current_setting('test.booking_start')::timestamptz + interval '30 minutes',
    null, pg_temp.cadastro_id(201))::text,
  current_setting('test.first_booking'),
  'repeticao com a mesma chave devolve a mesma reserva');
select throws_ok(
  format($$select public.create_public_appointment(%L, %L, %L, 'Outro Cliente', '81999991234', %L, %L, null, %L)$$,
    pg_temp.cadastro_id(1), pg_temp.cadastro_id(3), pg_temp.cadastro_id(4),
    current_setting('test.booking_start'),
    (current_setting('test.booking_start')::timestamptz + interval '30 minutes')::text,
    pg_temp.cadastro_id(201)),
  'P0001', 'PUBLIC_APPOINTMENT_IDEMPOTENCY_CONFLICT',
  'mesma chave com dados diferentes recusada');
reset role;
select is(
  (select count(*) from public.appointments where barbershop_id = pg_temp.cadastro_id(1)),
  1::bigint, 'repeticao nao duplicou a reserva');
select ok(not has_table_privilege('anon', 'private.public_booking_idempotency', 'SELECT'),
  'anon sem leitura das chaves de idempotencia');
select ok(has_function_privilege('authenticated', 'public.correct_barbershop_slug(text)', 'EXECUTE'),
  'dono autenticado executa a correcao');
select ok(not has_function_privilege('anon', 'public.correct_barbershop_slug(text)', 'EXECUTE'),
  'anon nao executa a correcao');
select ok(has_function_privilege('service_role',
  'public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,uuid)', 'EXECUTE'),
  'servidor executa a criacao publica');

select * from finish();
rollback;
