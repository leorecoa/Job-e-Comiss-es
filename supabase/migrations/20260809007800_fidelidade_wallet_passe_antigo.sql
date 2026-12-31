-- Fidelidade: histórico de passes aposentados da Google Wallet.
-- Gerar link novo troca o resumo do token e o objeto do passe salvo
-- deriva desse resumo: sem histórico, o passe antigo ficava ACTIVE
-- com QR morto e saldo congelado, sem caminho para inativar depois.
-- A rotação passa a registrar o resumo anterior nesta tabela e o
-- servidor inativa o objeto antigo, com nova tentativa nas
-- sincronizações seguintes até confirmar. Nenhum registro existente
-- é apagado ou reescrito. Aplicar somente com backup feito antes e
-- aprovação explícita do responsável; o código publicado antes desta
-- migração inativa o passe atual antes da rotação e degrada com
-- segurança, sem sucesso falso.

create table if not exists public.loyalty_wallet_retired_passes (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  card_id uuid not null,
  public_token_hash text not null
    check (public_token_hash ~ '^[0-9a-f]{64}$'),
  retired_at timestamptz not null default now(),
  inactivated_at timestamptz,
  unique (card_id, public_token_hash),
  foreign key (card_id, barbershop_id)
    references public.loyalty_cards(id, barbershop_id) on delete cascade
);

create index if not exists loyalty_wallet_retired_pending_idx
  on public.loyalty_wallet_retired_passes (barbershop_id, retired_at)
  where inactivated_at is null;
create index if not exists loyalty_wallet_retired_card_idx
  on public.loyalty_wallet_retired_passes (card_id, retired_at);

alter table public.loyalty_wallet_retired_passes enable row level security;

-- Leitura só da equipe ativa da própria barbearia, como os cartões.
-- Escrita somente pelas funções abaixo: visitante e equipe não
-- escrevem direto, e a credencial de servidor segue somente leitura
-- nas tabelas (migração 077).
drop policy if exists loyalty_wallet_retired_tenant_read
  on public.loyalty_wallet_retired_passes;
create policy loyalty_wallet_retired_tenant_read
  on public.loyalty_wallet_retired_passes
  for select to authenticated
  using (barbershop_id = private.current_user_active_barbershop_id());

revoke all on public.loyalty_wallet_retired_passes
  from public, anon, authenticated, service_role;
grant select on public.loyalty_wallet_retired_passes to authenticated;
grant select on public.loyalty_wallet_retired_passes to service_role;

-- Rotação registra o passe anterior antes de trocar o resumo: o
-- histórico nasce na mesma transação da troca, então nenhuma rotação
-- confirmada perde o caminho para inativar o passe antigo.
create or replace function public.ensure_loyalty_card(
  p_client_name text,
  p_client_phone_digits text,
  p_public_token_hash text,
  p_replace_existing boolean
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_active_barbershop_id();
  v_card public.loyalty_cards;
  v_retired boolean := false;
begin
  if v_shop is null then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if char_length(trim(coalesce(p_client_name, ''))) < 2
     or coalesce(p_client_phone_digits, '') !~ '^[1-9][0-9]{9,10}$'
     or coalesce(p_public_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_card from public.loyalty_cards
    where barbershop_id = v_shop
      and client_phone_digits = p_client_phone_digits
    for update;
  if found and not coalesce(p_replace_existing, false) then
    raise exception 'LOYALTY_CARD_EXISTS';
  end if;
  if found and v_card.public_token_hash <> p_public_token_hash then
    insert into public.loyalty_wallet_retired_passes (
      barbershop_id, card_id, public_token_hash
    ) values (
      v_shop, v_card.id, v_card.public_token_hash
    )
    on conflict (card_id, public_token_hash) do nothing;
    v_retired := true;
  end if;
  insert into public.loyalty_cards (
    barbershop_id, client_name, client_phone_digits, public_token_hash
  ) values (
    v_shop, trim(p_client_name), p_client_phone_digits, p_public_token_hash
  )
  on conflict (barbershop_id, client_phone_digits) do update
    set client_name = excluded.client_name,
        public_token_hash = excluded.public_token_hash,
        updated_at = now()
  returning * into v_card;
  return jsonb_build_object(
    'cardId', v_card.id,
    'clientName', v_card.client_name,
    'balance', private.loyalty_card_balance(v_card.id),
    'retiredWalletPass', v_retired
  );
end;
$$;

revoke all on function public.ensure_loyalty_card(text, text, text, boolean)
  from public, anon;
grant execute on function public.ensure_loyalty_card(text, text, text, boolean)
  to authenticated;

-- Confirmação da inativação pelo servidor, com a sessão da equipe:
-- só marca passe da própria barbearia e repetir a confirmação não
-- muda nada. Passe de outra barbearia responde não encontrado.
create or replace function public.mark_loyalty_wallet_retired_inactivated(
  p_retired_id uuid
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_active_barbershop_id();
  v_row public.loyalty_wallet_retired_passes;
begin
  if v_shop is null then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  update public.loyalty_wallet_retired_passes
    set inactivated_at = coalesce(inactivated_at, now())
    where id = p_retired_id
      and barbershop_id = v_shop
    returning * into v_row;
  if not found then
    raise exception 'LOYALTY_CARD_NOT_FOUND';
  end if;
  return jsonb_build_object(
    'retiredId', v_row.id,
    'inactivatedAt', v_row.inactivated_at
  );
end;
$$;

revoke all on function public.mark_loyalty_wallet_retired_inactivated(uuid)
  from public, anon, service_role;
grant execute on function public.mark_loyalty_wallet_retired_inactivated(uuid)
  to authenticated;
