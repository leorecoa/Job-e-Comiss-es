-- Migração 080: endereço público editável com apelido permanente.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

create function pg_temp.slug_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0080-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.slug_id(integer) to authenticated, service_role;

insert into public.barbershops(id, name, slug, operational_timezone, slot_step_minutes, business_hours)
select pg_temp.slug_id(1), 'Loja Um', 'loja-um-080', 'UTC', 30,
  (select jsonb_object_agg(day, jsonb_build_object('active', true, 'open', '00:00', 'close', '23:30'))
   from unnest(array['sunday','monday','tuesday','wednesday','thursday','friday','saturday']) day);
insert into public.barbershops(id, name, slug)
values (pg_temp.slug_id(2), 'Loja Dois', 'loja-dois-080');
insert into public.services(id, name, barbershop_id, price, duration_minutes, commission_rate)
values (pg_temp.slug_id(3), 'Corte', pg_temp.slug_id(1), 50, 30, 40);
insert into public.barbers(id, name, barbershop_id)
values (pg_temp.slug_id(4), 'Barbeiro Um', pg_temp.slug_id(1));

insert into auth.users(id, aud, role, email) values
  (pg_temp.slug_id(101), 'authenticated', 'authenticated', 'dono-um-080@example.test'),
  (pg_temp.slug_id(102), 'authenticated', 'authenticated', 'dono-dois-080@example.test'),
  (pg_temp.slug_id(103), 'authenticated', 'authenticated', 'barbeiro-080@example.test');
insert into public.profiles(id, role, active, barbershop_id, barber_id) values
  (pg_temp.slug_id(101), 'owner', true, pg_temp.slug_id(1), null),
  (pg_temp.slug_id(102), 'owner', true, pg_temp.slug_id(2), null),
  (pg_temp.slug_id(103), 'barber', true, pg_temp.slug_id(1), pg_temp.slug_id(4))
on conflict (id) do update set role = excluded.role, active = excluded.active,
  barbershop_id = excluded.barbershop_id, barber_id = excluded.barber_id;

select is(
  (select wallet_slug from public.barbershops where id = pg_temp.slug_id(1)),
  'loja-um-080', 'identidade da carteira nasce igual ao endereco inicial');

select set_config('request.jwt.claim.sub', pg_temp.slug_id(103)::text, true);
set local role authenticated;
select throws_ok(
  $$select public.change_barbershop_slug('loja-nova-080')$$,
  'P0001', 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED', 'barbeiro nao troca endereco');

select set_config('request.jwt.claim.sub', pg_temp.slug_id(101)::text, true);
select throws_ok(
  $$select public.change_barbershop_slug('loja-dois-080')$$,
  'P0001', 'BARBERSHOP_SLUG_TAKEN', 'endereco atual de outra loja recusado');
select throws_ok(
  $$select public.change_barbershop_slug('admin')$$,
  'P0001', 'BARBERSHOP_SLUG_RESERVED', 'palavra reservada recusada');
select is(
  public.change_barbershop_slug('loja-nova-080'),
  'loja-nova-080', 'dono troca o endereco publico');
select throws_ok(
  $$update public.barbershops set slug = 'pulo-direto-080' where id = pg_temp.slug_id(1)$$,
  'P0001', 'BARBERSHOP_SLUG_CHANGE_NOT_ALLOWED', 'escrita direta nao pula o historico');
reset role;

select is(
  (select slug from public.barbershops where id = pg_temp.slug_id(1)),
  'loja-nova-080', 'endereco novo gravado');
select is(
  (select wallet_slug from public.barbershops where id = pg_temp.slug_id(1)),
  'loja-um-080', 'identidade da carteira nao muda com o endereco');
select is(
  (select barbershop_id from public.barbershop_slug_aliases where alias = 'loja-um-080'),
  pg_temp.slug_id(1), 'endereco anterior vira apelido permanente');

set local role service_role;
select is(
  (select count(*) from public.get_public_services_by_slug('loja-um-080')),
  1::bigint, 'catalogo resolve pelo endereco anterior');
select ok(
  exists(select 1 from public.get_public_availability_by_slug(
    'loja-um-080', pg_temp.slug_id(3), pg_temp.slug_id(4),
    ((now() at time zone 'UTC')::date + 2))),
  'disponibilidade resolve pelo endereco anterior');
reset role;

select set_config('request.jwt.claim.sub', pg_temp.slug_id(102)::text, true);
set local role authenticated;
select throws_ok(
  $$select public.change_barbershop_slug('loja-um-080')$$,
  'P0001', 'BARBERSHOP_SLUG_TAKEN', 'apelido de outra loja nao pode ser tomado');

select set_config('request.jwt.claim.sub', pg_temp.slug_id(101)::text, true);
select is(
  public.change_barbershop_slug('loja-um-080'),
  'loja-um-080', 'dono pode voltar ao endereco anterior da propria loja');
reset role;
select is(
  (select barbershop_id from public.barbershop_slug_aliases where alias = 'loja-nova-080'),
  pg_temp.slug_id(1), 'endereco substituido entra no historico');
select ok(not exists(
  select 1 from public.barbershop_slug_aliases where alias = 'loja-um-080'),
  'endereco atual nao fica duplicado como apelido');
select ok(has_function_privilege('authenticated', 'public.change_barbershop_slug(text)', 'EXECUTE'),
  'dono autenticado executa a troca');
select ok(not has_function_privilege('anon', 'public.change_barbershop_slug(text)', 'EXECUTE'),
  'anon nao executa a troca');
select ok(not has_table_privilege('anon', 'public.barbershop_slug_aliases', 'SELECT'),
  'anon nao le apelidos');
select ok(has_table_privilege('service_role', 'public.barbershop_slug_aliases', 'SELECT')
  and not has_table_privilege('service_role', 'public.barbershop_slug_aliases', 'INSERT'),
  'servidor le apelidos sem escrever direto');

select * from finish();
rollback;
