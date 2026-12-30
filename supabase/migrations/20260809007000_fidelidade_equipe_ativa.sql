-- Fidelidade: leitura só de equipe ativa, link novo só com confirmação
-- explícita no servidor e desfazer lançamento com ajuste no livro.
-- Nenhum registro existente é apagado ou reescrito. Aplicar somente com
-- backup feito antes e aprovação explícita do responsável; o código
-- publicado antes desta migração degrada com segurança.

-- Barbearia da sessão somente para membro ativo (dono ou barbeiro).
-- A leitura das tabelas de selos usava a barbearia sem conferir ativo,
-- e equipe desativada com sessão válida lia nome/telefone dos cartões.
create or replace function private.current_user_active_barbershop_id()
returns uuid
language sql stable security definer
set search_path to 'public', 'private'
as $$
  select p.barbershop_id
  from public.profiles p
  where p.id = auth.uid()
    and p.active = true
    and p.role in ('owner', 'barber')
  limit 1;
$$;

revoke all on function private.current_user_active_barbershop_id() from public, anon;
grant execute on function private.current_user_active_barbershop_id() to authenticated;

drop policy if exists loyalty_programs_tenant_read on public.loyalty_programs;
create policy loyalty_programs_tenant_read on public.loyalty_programs
  for select to authenticated
  using (barbershop_id = private.current_user_active_barbershop_id());

drop policy if exists loyalty_cards_tenant_read on public.loyalty_cards;
create policy loyalty_cards_tenant_read on public.loyalty_cards
  for select to authenticated
  using (barbershop_id = private.current_user_active_barbershop_id());

drop policy if exists loyalty_stamp_events_tenant_read on public.loyalty_stamp_events;
create policy loyalty_stamp_events_tenant_read on public.loyalty_stamp_events
  for select to authenticated
  using (barbershop_id = private.current_user_active_barbershop_id());

-- Criar cartão de cliente existente não troca o token em silêncio:
-- sem p_replace_existing, telefone já cadastrado devolve
-- LOYALTY_CARD_EXISTS e nada muda. Com confirmação explícita da
-- equipe, o link novo substitui o anterior como antes.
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
    'balance', private.loyalty_card_balance(v_card.id)
  );
end;
$$;

-- Assinatura antiga passa a recusar substituição silenciosa.
create or replace function public.ensure_loyalty_card(
  p_client_name text,
  p_client_phone_digits text,
  p_public_token_hash text
)
returns jsonb
language sql security definer
set search_path to 'public', 'private'
as $$
  select public.ensure_loyalty_card(
    p_client_name, p_client_phone_digits, p_public_token_hash, false
  );
$$;

revoke all on function public.ensure_loyalty_card(text, text, text, boolean) from public, anon;
grant execute on function public.ensure_loyalty_card(text, text, text, boolean) to authenticated;
revoke all on function public.ensure_loyalty_card(text, text, text) from public, anon;
grant execute on function public.ensure_loyalty_card(text, text, text) to authenticated;

-- Desfaz o último lançamento com evento de ajuste, sem apagar o livro.
-- Ajuste não é desfeito de novo: depois de desfazer, só um lançamento
-- novo pode ser desfeito.
create or replace function public.undo_last_loyalty_stamp(
  p_card_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'private'
as $$
declare
  v_shop uuid := private.current_user_active_barbershop_id();
  v_card public.loyalty_cards;
  v_last public.loyalty_stamp_events;
begin
  if v_shop is null then
    raise exception 'LOYALTY_NOT_AUTHENTICATED';
  end if;
  perform private.assert_tenant_write_entitlement(v_shop);
  if char_length(coalesce(p_idempotency_key, '')) < 8 then
    raise exception 'LOYALTY_INVALID_INPUT';
  end if;
  select * into v_card from public.loyalty_cards
    where id = p_card_id and barbershop_id = v_shop
    for update;
  if not found then
    raise exception 'LOYALTY_CARD_NOT_FOUND';
  end if;
  if exists (
    select 1 from public.loyalty_stamp_events
    where barbershop_id = v_shop and idempotency_key = p_idempotency_key
  ) then
    return jsonb_build_object(
      'cardId', v_card.id,
      'balance', private.loyalty_card_balance(v_card.id),
      'duplicated', true
    );
  end if;
  select * into v_last from public.loyalty_stamp_events
    where card_id = v_card.id
    order by created_at desc, id desc
    limit 1;
  if not found or v_last.kind = 'adjust' then
    raise exception 'LOYALTY_NOTHING_TO_UNDO';
  end if;
  insert into public.loyalty_stamp_events (
    barbershop_id, card_id, kind, stamps, idempotency_key, created_by
  ) values (
    v_shop, v_card.id, 'adjust', -v_last.stamps, p_idempotency_key, auth.uid()
  );
  return jsonb_build_object(
    'cardId', v_card.id,
    'balance', private.loyalty_card_balance(v_card.id),
    'duplicated', false
  );
end;
$$;

revoke all on function public.undo_last_loyalty_stamp(uuid, text) from public, anon;
grant execute on function public.undo_last_loyalty_stamp(uuid, text) to authenticated;
