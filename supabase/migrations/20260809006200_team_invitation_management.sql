-- 062: gestao completa do convite de equipe.
--
-- Fecha as lacunas de produto e abuso do convite sem mudar o desenho
-- de seguranca existente (token de 256 bits, somente hash SHA-256 no
-- banco, 48 horas, uso unico, papel forcado barber):
-- - lista de convites pendentes/expirados para o dono, com revogar e
--   reemitir pela tela mesmo depois de fechar o resultado da emissao;
-- - desvincular o barbeiro com registro de auditoria, sem apagar
--   agendamentos nem historico financeiro;
-- - limite de emissao por barbearia e de envio/reenvio de e-mail por
--   convite e por barbearia;
-- - aviso na emissao quando o e-mail ja pertence a conta de dono ou a
--   barbeiro vinculado, e erro especifico no aceite quando a conta
--   autenticada nao e a destinataria do convite;
-- - emitir e aceitar convite entram na trava de escrita da assinatura
--   (058): cancelada ou teste vencido alem da tolerancia nao vincula
--   gente nova. Revogar, desvincular e listar continuam permitidos,
--   porque removem acesso ou sao leitura. Parceira fundadora, teste
--   valido e tolerancia seguem normais.

begin;

create table public.team_invitation_email_sends (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.team_invitations(id) on delete restrict,
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  sent_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index team_invitation_email_sends_shop_sent_idx
  on public.team_invitation_email_sends (barbershop_id, sent_at desc);
create index team_invitation_email_sends_invitation_sent_idx
  on public.team_invitation_email_sends (invitation_id, sent_at desc);
alter table public.team_invitation_email_sends enable row level security;
revoke all on table public.team_invitation_email_sends
  from public, anon, authenticated, service_role;
comment on table public.team_invitation_email_sends is
  'Registro de envio de e-mail de convite para limite de reenvio. Sem acesso direto de navegador ou servidor; somente pelas funcoes desta migracao.';

create table public.team_access_audit (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  barber_id uuid not null,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (action in ('unlinked')),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);
create index team_access_audit_shop_created_idx
  on public.team_access_audit (barbershop_id, created_at desc);
alter table public.team_access_audit enable row level security;
revoke all on table public.team_access_audit
  from public, anon, authenticated, service_role;
comment on table public.team_access_audit is
  'Auditoria de remocao de acesso da equipe. Sem acesso direto; gravada somente pela funcao de desvinculo do dono.';

-- Lista do dono: pendentes e expirados ainda nao aceitos nem revogados.
create function public.list_team_invitations()
returns table(
  invitation_id uuid, barber_id uuid, barber_name text,
  recipient_email text, created_at timestamptz, expires_at timestamptz,
  expired boolean
)
language plpgsql stable security definer set search_path = pg_catalog
as $$
declare
  v_owner public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select p.* into v_owner from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner';
  if not found or v_owner.barbershop_id is null then
    raise exception 'TEAM_INVITATION_FORBIDDEN';
  end if;
  return query
    select i.id, i.barber_id, b.name, i.recipient_email, i.created_at,
      i.expires_at, i.expires_at <= pg_catalog.clock_timestamp()
    from public.team_invitations i
    join public.barbers b
      on b.id = i.barber_id and b.barbershop_id = i.barbershop_id
    where i.barbershop_id = v_owner.barbershop_id
      and i.accepted_at is null and i.revoked_at is null
    order by i.expires_at asc, i.created_at asc;
end;
$$;

-- Profissionais com conta vinculada, para a tela oferecer o desvinculo
-- somente onde existe vinculo.
create function public.list_linked_barber_profiles()
returns table(barber_id uuid)
language plpgsql stable security definer set search_path = pg_catalog
as $$
declare
  v_owner public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select p.* into v_owner from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner';
  if not found or v_owner.barbershop_id is null then
    raise exception 'TEAM_INVITATION_FORBIDDEN';
  end if;
  return query
    select p.barber_id from public.profiles p
    where p.barbershop_id = v_owner.barbershop_id
      and p.barber_id is not null and p.role = 'barber';
end;
$$;

-- Desvinculo pelo dono: remove o acesso, revoga convite pendente do
-- profissional e registra auditoria. Agendamentos, financeiro e o
-- cadastro do profissional nao sao apagados.
create function public.unlink_barber_profile(p_barber_id uuid)
returns void
language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare
  v_owner public.profiles%rowtype;
  v_profile public.profiles%rowtype;
  v_now timestamptz;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select p.* into v_owner from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner' for update;
  if not found or v_owner.barbershop_id is null then
    raise exception 'TEAM_INVITATION_FORBIDDEN';
  end if;
  perform 1 from public.barbers b where b.id = p_barber_id
    and b.barbershop_id = v_owner.barbershop_id for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  select p.* into v_profile from public.profiles p
    where p.barber_id = p_barber_id
      and p.barbershop_id = v_owner.barbershop_id
      and p.role = 'barber' for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  v_now := pg_catalog.clock_timestamp();
  update public.profiles
    set barbershop_id = null, barber_id = null, updated_at = v_now
    where id = v_profile.id;
  update public.team_invitations i set revoked_at = v_now
    where i.barber_id = p_barber_id
      and i.barbershop_id = v_owner.barbershop_id
      and i.accepted_at is null and i.revoked_at is null;
  insert into public.team_access_audit
    (barbershop_id, barber_id, profile_id, actor_id, action, created_at)
  values (v_owner.barbershop_id, p_barber_id, v_profile.id, v_owner.id,
    'unlinked', v_now);
exception when integrity_constraint_violation then
  raise exception 'TEAM_INVITATION_UNAVAILABLE';
end;
$$;

-- Emissao com trava de escrita, limite por barbearia e aviso de conta
-- incompativel. O aviso so aparece para o dono autenticado que informou
-- o e-mail; nenhuma consulta publica de existencia e criada.
create or replace function public.issue_team_invitation(p_barber_id uuid, p_recipient_email text)
returns table(invitation_id uuid, token text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare
  v_owner public.profiles%rowtype;
  v_email text;
  v_token text;
  v_id uuid;
  v_now timestamptz;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select p.* into v_owner from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'owner' for update;
  if not found or v_owner.barbershop_id is null then
    raise exception 'TEAM_INVITATION_FORBIDDEN';
  end if;
  perform private.assert_tenant_write_entitlement(v_owner.barbershop_id);
  v_email := pg_catalog.lower(pg_catalog.btrim(p_recipient_email));
  if p_barber_id is null or v_email is null
    or pg_catalog.char_length(v_email) not between 3 and 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'TEAM_INVITATION_INPUT_INVALID';
  end if;
  perform 1 from public.barbers b where b.id = p_barber_id
    and b.barbershop_id = v_owner.barbershop_id and b.active for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  if exists (select 1 from public.profiles p where p.barber_id = p_barber_id) then
    raise exception 'TEAM_INVITATION_UNAVAILABLE';
  end if;
  if exists (
    select 1 from auth.users u
    join public.profiles p on p.id = u.id
    where pg_catalog.lower(pg_catalog.btrim(u.email)) = v_email
      and (p.role = 'owner' or p.barber_id is not null)
  ) then
    raise exception 'TEAM_INVITATION_RECIPIENT_INCOMPATIBLE';
  end if;
  v_now := pg_catalog.clock_timestamp();
  if (select pg_catalog.count(*) from public.team_invitations i
      where i.barbershop_id = v_owner.barbershop_id
        and i.created_at > v_now - interval '1 hour') >= 10 then
    raise exception 'TEAM_INVITATION_RATE_LIMITED';
  end if;
  update public.team_invitations i set revoked_at = v_now
    where i.barber_id = p_barber_id and i.barbershop_id = v_owner.barbershop_id
      and i.accepted_at is null and i.revoked_at is null;
  v_token := pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.team_invitations
    (barbershop_id, barber_id, recipient_email, token_hash, created_by, created_at, expires_at)
  values (v_owner.barbershop_id, p_barber_id, v_email,
    extensions.digest(v_token, 'sha256'), v_owner.id, v_now, v_now + interval '48 hours')
  returning id into v_id;
  return query select v_id, v_token, v_now + interval '48 hours';
exception when integrity_constraint_violation then
  raise exception 'TEAM_INVITATION_UNAVAILABLE';
end;
$$;

-- Aceite com trava de escrita e erro especifico de e-mail divergente.
-- O erro especifico so e devolvido a quem apresentou token valido e
-- pendente; token invalido, expirado, revogado ou aceito continua com
-- o erro generico unico.
create or replace function public.accept_team_invitation(p_token text)
returns void
language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare
  v_initial public.team_invitations%rowtype;
  v_invite public.team_invitations%rowtype;
  v_profile public.profiles%rowtype;
  v_email text;
  v_confirmed timestamptz;
  v_now timestamptz;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_token is null or pg_catalog.length(p_token) <> 64 or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'TEAM_INVITATION_UNAVAILABLE';
  end if;
  perform 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'barber';
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  select i.* into v_initial from public.team_invitations i
    where i.token_hash = extensions.digest(p_token, 'sha256');
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  perform 1 from public.barbers b where b.id = v_initial.barber_id
    and b.barbershop_id = v_initial.barbershop_id and b.active for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  select pg_catalog.lower(pg_catalog.btrim(u.email)), u.email_confirmed_at
    into v_email, v_confirmed from auth.users u where u.id = auth.uid() for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  select p.* into v_profile from public.profiles p where p.id = auth.uid() for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  select i.* into v_invite from public.team_invitations i
    where i.id = v_initial.id and i.barber_id = v_initial.barber_id
      and i.barbershop_id = v_initial.barbershop_id
      and i.token_hash = extensions.digest(p_token, 'sha256') for update;
  if not found then raise exception 'TEAM_INVITATION_UNAVAILABLE'; end if;
  v_now := pg_catalog.clock_timestamp();
  if v_invite.accepted_at is not null or v_invite.revoked_at is not null
    or v_invite.expires_at <= v_now or v_invite.created_at > v_now then
    raise exception 'TEAM_INVITATION_UNAVAILABLE';
  end if;
  if v_confirmed is not null and v_email is distinct from v_invite.recipient_email then
    raise exception 'TEAM_INVITATION_EMAIL_MISMATCH';
  end if;
  perform private.assert_tenant_write_entitlement(v_invite.barbershop_id);
  if v_confirmed is null
    or v_profile.active is distinct from true or v_profile.role is distinct from 'barber'
    or ((v_profile.barbershop_id is null and v_profile.barber_id is null)
      or (v_profile.barbershop_id = v_invite.barbershop_id and v_profile.barber_id = v_invite.barber_id)) is distinct from true then
    raise exception 'TEAM_INVITATION_UNAVAILABLE';
  end if;
  if exists (select 1 from public.profiles p
    where p.barber_id = v_invite.barber_id and p.id <> auth.uid()) then
    raise exception 'TEAM_INVITATION_UNAVAILABLE';
  end if;
  update public.profiles set barbershop_id = v_invite.barbershop_id,
    barber_id = v_invite.barber_id, role = 'barber', updated_at = v_now where id = auth.uid();
  update public.team_invitations set accepted_at = v_now, accepted_by = auth.uid()
    where id = v_invite.id;
exception when integrity_constraint_violation then
  raise exception 'TEAM_INVITATION_UNAVAILABLE';
end;
$$;

-- Reserva do envio de e-mail: valida dono e convite como o contexto da
-- 049, aplica o limite e registra o envio na mesma transacao. O
-- servidor so chama o provedor depois da reserva confirmada.
create function public.claim_invitation_email_send(p_actor_id uuid, p_token text)
returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog
as $$
declare
  v_invitation record;
  v_now timestamptz;
begin
  if p_actor_id is null or p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  select i.id, i.barbershop_id, i.recipient_email, i.expires_at,
    b.name as barber_name, s.name as barbershop_name
  into v_invitation
  from public.team_invitations as i
  join public.barbers as b
    on b.id = i.barber_id and b.barbershop_id = i.barbershop_id
  join public.barbershops as s on s.id = i.barbershop_id
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and i.accepted_at is null and i.revoked_at is null
    and i.expires_at > pg_catalog.clock_timestamp()
    and b.active is true and s.active is true
  for update of i;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  if not exists (
    select 1 from public.profiles as p
    where p.id = p_actor_id and p.active is true and p.role = 'owner'
      and p.barbershop_id = v_invitation.barbershop_id
  ) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;
  v_now := pg_catalog.clock_timestamp();
  if exists (
      select 1 from public.team_invitation_email_sends e
      where e.invitation_id = v_invitation.id
        and e.sent_at > v_now - interval '5 minutes')
    or (select pg_catalog.count(*) from public.team_invitation_email_sends e
        where e.barbershop_id = v_invitation.barbershop_id
          and e.sent_at > v_now - interval '1 hour') >= 10 then
    return pg_catalog.jsonb_build_object('status', 'rate_limited');
  end if;
  insert into public.team_invitation_email_sends
    (invitation_id, barbershop_id, sent_at)
  values (v_invitation.id, v_invitation.barbershop_id, v_now);
  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'recipient_email', v_invitation.recipient_email,
    'barber_name', v_invitation.barber_name,
    'barbershop_name', v_invitation.barbershop_name,
    'expires_at', v_invitation.expires_at
  );
end;
$$;

revoke all on function public.list_team_invitations(),
  public.list_linked_barber_profiles(), public.unlink_barber_profile(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.list_team_invitations(),
  public.list_linked_barber_profiles(), public.unlink_barber_profile(uuid)
  to authenticated;
revoke all on function public.claim_invitation_email_send(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_invitation_email_send(uuid, text)
  to service_role;

comment on function public.list_team_invitations() is
  'Dono apenas: convites pendentes e expirados da propria barbearia, sem token nem hash.';
comment on function public.unlink_barber_profile(uuid) is
  'Dono apenas: remove o vinculo do barbeiro, revoga convite pendente e registra auditoria, sem apagar historico.';
comment on function public.claim_invitation_email_send(uuid, text) is
  'Servidor apenas: reserva o envio de e-mail do convite com limite por convite e por barbearia.';

commit;
