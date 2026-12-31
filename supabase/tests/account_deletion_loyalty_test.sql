-- Migração 079: excluir o proprietário apaga a fidelidade da
-- barbearia (cartões, eventos, programa e passes aposentados) sem
-- tocar em outra barbearia; profissional excluído só perde o vínculo
-- dos lançamentos que fez. Fixtures transacionais próprias.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

create function pg_temp.deletion_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0079-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.deletion_id(1), 'Exclusão fixture', 'exclusao-fixture-079', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.deletion_id(2), 'Exclusão outra', 'exclusao-outra-079', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.tenant_subscriptions(barbershop_id, plan_code, status)
values (pg_temp.deletion_id(1), 'essencial', 'canceled'),
       (pg_temp.deletion_id(2), 'essencial', 'active');
insert into auth.users (id, aud, role, email, created_at, updated_at)
values
  (pg_temp.deletion_id(11), 'authenticated', 'authenticated', 'dono-exclusao@example.test', now(), now()),
  (pg_temp.deletion_id(12), 'authenticated', 'authenticated', 'dono-outra-exclusao@example.test', now(), now()),
  (pg_temp.deletion_id(13), 'authenticated', 'authenticated', 'profissional-exclusao@example.test', now(), now());
insert into public.barbers (id, name, barbershop_id)
values (pg_temp.deletion_id(31), 'Profissional Exclusão', pg_temp.deletion_id(2));
insert into public.profiles (id, display_name, role, active, barbershop_id, barber_id)
values
  (pg_temp.deletion_id(11), 'Dono Exclusão', 'owner', true, pg_temp.deletion_id(1), null),
  (pg_temp.deletion_id(12), 'Dono Outra', 'owner', true, pg_temp.deletion_id(2), null),
  (pg_temp.deletion_id(13), 'Profissional Exclusão', 'barber', true, pg_temp.deletion_id(2), pg_temp.deletion_id(31));
insert into public.loyalty_programs (barbershop_id, enabled, stamps_required, referral_stamps)
values (pg_temp.deletion_id(1), true, 10, 1),
       (pg_temp.deletion_id(2), true, 10, 1);
insert into public.loyalty_cards (id, barbershop_id, client_name, client_phone_digits, public_token_hash)
values
  (pg_temp.deletion_id(21), pg_temp.deletion_id(1), 'Cliente Um', '81999990001', repeat('a', 64)),
  (pg_temp.deletion_id(22), pg_temp.deletion_id(1), 'Cliente Dois', '81999990002', repeat('b', 64)),
  (pg_temp.deletion_id(23), pg_temp.deletion_id(2), 'Cliente Outra', '81999990003', repeat('c', 64));
insert into public.loyalty_stamp_events (barbershop_id, card_id, kind, stamps, idempotency_key, created_by)
values
  (pg_temp.deletion_id(1), pg_temp.deletion_id(21), 'earn', 1, 'exclusao-079-evento-1', pg_temp.deletion_id(11)),
  (pg_temp.deletion_id(2), pg_temp.deletion_id(23), 'earn', 1, 'exclusao-079-evento-2', pg_temp.deletion_id(13));
insert into public.loyalty_wallet_retired_passes (barbershop_id, card_id, public_token_hash)
values
  (pg_temp.deletion_id(1), pg_temp.deletion_id(21), repeat('d', 64)),
  (pg_temp.deletion_id(2), pg_temp.deletion_id(23), repeat('e', 64));

select ok(has_function_privilege('service_role',
    'public.delete_own_account_data(uuid)', 'EXECUTE')
  and not has_function_privilege('anon',
    'public.delete_own_account_data(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated',
    'public.delete_own_account_data(uuid)', 'EXECUTE'),
  'exclusao executavel somente pelo servidor');

select set_config('test.deletion_result',
  public.delete_own_account_data(pg_temp.deletion_id(11))::text, true);
select is((current_setting('test.deletion_result')::jsonb
    ->> 'loyalty_cards_deleted')::integer,
  2, 'resultado declara cartoes de selos apagados');
select is((select count(*) from public.loyalty_cards
  where barbershop_id = pg_temp.deletion_id(1)), 0::bigint,
  'nome telefone e resumo dos clientes de selos apagados');
select is((select count(*) from public.loyalty_stamp_events
  where barbershop_id = pg_temp.deletion_id(1)), 0::bigint,
  'livro de eventos de selos apagado');
select is((select count(*) from public.loyalty_programs
  where barbershop_id = pg_temp.deletion_id(1)), 0::bigint,
  'programa de selos apagado');
select is((select count(*) from public.loyalty_wallet_retired_passes
  where barbershop_id = pg_temp.deletion_id(1)), 0::bigint,
  'historico de passes aposentados apagado');
select ok((select name = 'Barbearia excluída' and active = false
  from public.barbershops where id = pg_temp.deletion_id(1)),
  'barbearia anonimizada e desativada como antes');
select is((select count(*) from public.loyalty_cards
  where barbershop_id = pg_temp.deletion_id(2)), 1::bigint,
  'cartao de outra barbearia intacto');
select ok((select count(*) from public.loyalty_programs
    where barbershop_id = pg_temp.deletion_id(2)) = 1
  and (select count(*) from public.loyalty_stamp_events
    where barbershop_id = pg_temp.deletion_id(2)) = 1
  and (select count(*) from public.loyalty_wallet_retired_passes
    where barbershop_id = pg_temp.deletion_id(2)) = 1,
  'programa eventos e historico de outra barbearia intactos');
select ok((select display_name is null and active = false
  from public.profiles where id = pg_temp.deletion_id(11)),
  'perfil do proprietario anonimizado e desativado');

-- Repetir a exclusão conclui o mesmo estado, sem erro.
select set_config('test.deletion_repeat',
  public.delete_own_account_data(pg_temp.deletion_id(11))::text, true);
select is((current_setting('test.deletion_repeat')::jsonb
    ->> 'loyalty_cards_deleted')::integer,
  0, 'repeticao idempotente sem cartao recuperavel');

-- Profissional: cartões da barbearia que continua ficam; só o
-- vínculo dele nos lançamentos some.
select set_config('test.deletion_barber',
  public.delete_own_account_data(pg_temp.deletion_id(13))::text, true);
select is((select count(*) from public.loyalty_cards
  where barbershop_id = pg_temp.deletion_id(2)), 1::bigint,
  'excluir profissional nao apaga cartoes da barbearia');
select ok((select created_by is null from public.loyalty_stamp_events
  where barbershop_id = pg_temp.deletion_id(2)),
  'lancamento do profissional excluido perde o vinculo');

select * from finish();
rollback;
