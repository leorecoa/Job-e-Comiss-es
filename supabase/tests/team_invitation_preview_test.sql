begin;
select no_plan();
create function pg_temp.i(n integer) returns uuid language sql immutable as $$
  select ('eeee0064-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into public.barbershops(id,name,slug) values
  (pg_temp.i(1),'Preview A','preview-064-a'),(pg_temp.i(2),'Preview B','preview-064-b');
insert into public.tenant_subscriptions(barbershop_id,plan_code,status) values(pg_temp.i(1),'founding_partner','active'),(pg_temp.i(2),'founding_partner','active');
insert into public.barbers(id,name,barbershop_id,active) values
  (pg_temp.i(10),'Profissional Preview',pg_temp.i(1),true),
  (pg_temp.i(11),'Outro Profissional',pg_temp.i(2),true);
insert into auth.users(id,aud,role,email,email_confirmed_at,raw_user_meta_data) values
  (pg_temp.i(101),'authenticated','authenticated','preview-owner@example.test',now(),
    jsonb_build_object('role','owner'));
update public.profiles set barbershop_id=pg_temp.i(1) where id=pg_temp.i(101);

create function pg_temp.call_as(n integer, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.i(n),'role','authenticated')::text,true);
  perform set_config('role','authenticated',true);
  execute q into r;
  reset role;
  return r;
exception when others then
  reset role;
  raise;
end;
$$;
create temp table issued as
  select pg_temp.call_as(101, format(
    'select to_jsonb(x) from public.issue_team_invitation(%L,%L) x',
    pg_temp.i(10), 'preview-barber@example.test')) as result;

select is(
  (select barbershop_name from public.preview_team_invitation(
    (select result->>'token' from issued))),
  'Preview A', 'preview shows inviting barbershop');
select is(
  (select barber_name from public.preview_team_invitation(
    (select result->>'token' from issued))),
  'Profissional Preview', 'preview shows professional');
select ok(
  (select expires_at > now() from public.preview_team_invitation(
    (select result->>'token' from issued))),
  'preview shows future expiry');
select is((select count(*) from public.preview_team_invitation(repeat('a',64))),
  0::bigint, 'unknown token returns empty');
select is((select count(*) from public.preview_team_invitation('bad')),
  0::bigint, 'malformed token returns empty');
select is((select count(*) from public.preview_team_invitation(null)),
  0::bigint, 'null token returns empty');

update public.team_invitations
  set created_at = now() - interval '49 hours',
      expires_at = now() - interval '1 hour'
  where id = (select (result->>'invitation_id')::uuid from issued);
select is((select count(*) from public.preview_team_invitation(
    (select result->>'token' from issued))),
  0::bigint, 'expired invitation returns empty');
update public.team_invitations
  set created_at = now() - interval '47 hours',
      expires_at = now() + interval '1 hour', revoked_at = now()
  where id = (select (result->>'invitation_id')::uuid from issued);
select is((select count(*) from public.preview_team_invitation(
    (select result->>'token' from issued))),
  0::bigint, 'revoked invitation returns empty');
update public.team_invitations
  set revoked_at = null, accepted_at = now(), accepted_by = pg_temp.i(101)
  where id = (select (result->>'invitation_id')::uuid from issued);
select is((select count(*) from public.preview_team_invitation(
    (select result->>'token' from issued))),
  0::bigint, 'accepted invitation returns empty');

select ok(has_function_privilege('anon','public.preview_team_invitation(text)','execute')
  and has_function_privilege('authenticated','public.preview_team_invitation(text)','execute')
  and not has_function_privilege('service_role','public.preview_team_invitation(text)','execute'),
  'preview execute only for anon and authenticated');
select is((select prosecdef from pg_proc
  where oid = 'public.preview_team_invitation(text)'::regprocedure),
  true, 'preview remains security definer');
select is((select proconfig from pg_proc
  where oid = 'public.preview_team_invitation(text)'::regprocedure),
  array['search_path=pg_catalog'], 'preview keeps controlled search_path');

rollback;
