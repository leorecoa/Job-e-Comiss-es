-- Fase 5 (onboarding): contexto para envio formal do convite por e-mail.
--
-- Preparada, aplicação remota pendente (manual, no SQL Editor, depois das
-- migrações 046-048). Sem ela, POST /api/invitations/send-email responde
-- 503 INVITATION_EMAIL_UNAVAILABLE e o link manual atual continua valendo.
--
-- Segurança: somente o servidor (service_role) executa. O destinatário e
-- os nomes vêm do banco, nunca do corpo da requisição: o endpoint recebe
-- só o token e o id validado da sessão. Quem pede precisa ser o
-- proprietário ativo da mesma barbearia do convite; convite de outra
-- barbearia, expirado, revogado ou já aceito é "não encontrado", sem
-- vazar existência nem dados de outro tenant. O token bruto nunca é
-- gravado nem retornado por esta função (só o hash já existe no banco).

create or replace function public.invitation_email_context(
  p_actor_id uuid,
  p_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_invitation record;
begin
  if p_actor_id is null
    or p_token is null
    or p_token !~ '^[0-9a-f]{64}$' then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  select
    i.barbershop_id,
    i.recipient_email,
    i.expires_at,
    b.name as barber_name,
    s.name as barbershop_name
  into v_invitation
  from public.team_invitations as i
  join public.barbers as b
    on b.id = i.barber_id and b.barbershop_id = i.barbershop_id
  join public.barbershops as s
    on s.id = i.barbershop_id
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > pg_catalog.now()
    and b.active is true
    and s.active is true;

  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  if not exists (
    select 1
    from public.profiles as p
    where p.id = p_actor_id
      and p.active is true
      and p.role = 'owner'
      and p.barbershop_id = v_invitation.barbershop_id
  ) then
    return pg_catalog.jsonb_build_object('status', 'not_found');
  end if;

  return pg_catalog.jsonb_build_object(
    'status', 'ok',
    'recipient_email', v_invitation.recipient_email,
    'barber_name', v_invitation.barber_name,
    'barbershop_name', v_invitation.barbershop_name,
    'expires_at', v_invitation.expires_at
  );
end;
$$;

revoke all on function public.invitation_email_context(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.invitation_email_context(uuid, text)
  to service_role;

comment on function public.invitation_email_context(uuid, text) is
  'Servidor apenas (service_role): contexto do convite pendente para envio por e-mail, somente para o proprietário ativo da mesma barbearia. Destinatário vem do banco; token bruto nunca é gravado nem retornado.';

-- Verificação somente leitura; todos os resultados devem ser true.
select role_name,
  not has_function_privilege(
    role_name,
    'public.invitation_email_context(uuid, text)',
    'EXECUTE'
  ) as execute_denied
from unnest(array['anon', 'authenticated']) as roles(role_name);
