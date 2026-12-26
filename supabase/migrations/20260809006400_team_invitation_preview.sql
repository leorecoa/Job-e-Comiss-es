-- 064: previa do convite de equipe antes do aceite.
--
-- Quem recebe o link ve de qual barbearia e para qual profissional e o
-- convite antes de entrar ou aceitar, sem vazar token, hash, e-mail do
-- destinatario nem dado de outro tenant. A leitura e estreita: somente
-- quem apresenta o token de 256 bits (guardado so como hash SHA-256)
-- recebe nome da barbearia, nome do profissional e validade, e somente
-- enquanto o convite esta pendente e dentro das 48 horas. Token
-- invalido, expirado, revogado ou ja aceito devolve o mesmo resultado
-- vazio, sem enumeracao. Aceite, emissao, uso unico e papel forcado
-- barber nao mudam.

begin;

create function public.preview_team_invitation(p_token text)
returns table(barbershop_name text, barber_name text, expires_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if p_token is null or pg_catalog.length(p_token) <> 64
    or p_token !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  return query
    select s.name, b.name, i.expires_at
    from public.team_invitations i
    join public.barbershops s
      on s.id = i.barbershop_id and s.active is true
    join public.barbers b
      on b.id = i.barber_id and b.barbershop_id = i.barbershop_id
      and b.active is true
    where i.token_hash = extensions.digest(p_token, 'sha256')
      and i.accepted_at is null
      and i.revoked_at is null
      and i.created_at <= pg_catalog.clock_timestamp()
      and i.expires_at > pg_catalog.clock_timestamp();
end;
$$;

revoke all on function public.preview_team_invitation(text)
  from public, anon, authenticated, service_role;
grant execute on function public.preview_team_invitation(text)
  to anon, authenticated;

comment on function public.preview_team_invitation(text) is
  'Previa estreita do convite pendente para quem apresenta o token: nome da barbearia, profissional e validade. Token invalido, expirado, revogado ou aceito devolve vazio, sem enumeracao.';

commit;
