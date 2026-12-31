-- Exclusão da conta trata a fidelidade por selos.
--
-- A função transacional de exclusão (055/063) não conhecia as tabelas
-- de fidelidade (069/070/078): ao excluir o proprietário, nome,
-- telefone e resumo do token dos clientes de selos permaneciam no
-- banco e o passe salvo na Google Wallet seguia ativo com marca e
-- saldo de uma barbearia encerrada.
--
-- Esta migração substitui a função mantendo todo o comportamento
-- anterior e acrescentando, para o proprietário: apagar eventos,
-- cartões, programa e histórico de passes aposentados da barbearia.
-- Selo não é registro financeiro nem fiscal a reter; atendimentos,
-- comissões, vales, pagamentos e o livro de cobranças continuam
-- retidos anonimizados, como já era. Para qualquer papel,
-- lançamentos de selos feitos pela pessoa em barbearia que continua
-- operando perdem o vínculo com ela, sem tocar nos cartões da
-- barbearia. A inativação dos passes na Google Wallet é feita pelo
-- servidor antes de chamar esta função, enquanto o endereço público
-- e os resumos dos tokens ainda existem; falha da carteira impede a
-- exclusão sem apagar nada. Compatível sem a migração 078: sem a
-- tabela do histórico, só essa parte não se aplica. Nenhum registro
-- de outra barbearia é tocado.
--
-- Aplicar somente com backup feito antes e aprovação explícita do
-- responsável; o merge não aplica migração em produção.

create or replace function public.delete_own_account_data(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_shop uuid;
  v_storage_prefix text;
  v_loyalty_cards_deleted integer := 0;
begin
  if p_user_id is null then
    raise exception using errcode = 'P0001', message = 'ACCOUNT_DELETION_INVALID';
  end if;

  select p.* into v_profile
  from public.profiles as p
  where p.id = p_user_id
  for update;

  if not found then
    -- Conta de autenticação sem perfil (cadastro incompleto): nada a
    -- apagar no banco; o endpoint segue para excluir o Auth.
    return pg_catalog.jsonb_build_object('result', 'no_profile');
  end if;

  v_shop := v_profile.barbershop_id;

  if v_profile.role = 'owner' and v_shop is not null then
    perform 1 from public.barbershops as b where b.id = v_shop for update;
    if not found then
      v_shop := null;
    end if;
  end if;

  if v_profile.role = 'owner' and v_shop is not null then
    -- Recorrência viva no provedor bloqueia em qualquer estado
    -- (teste, aguardando pagamento, inadimplente, ativa, pausada),
    -- salvo cancelamento já confirmado no provedor pelo endpoint
    -- (provider_canceled_at) ou cancelamento agendado, cuja
    -- recorrência já foi encerrada no agendamento (063). Sem isso,
    -- apagar os ids do provedor deixaria cobrança órfã cobrando.
    if exists (
      select 1 from public.tenant_subscriptions as s
      where s.barbershop_id = v_shop
        and s.asaas_subscription_id is not null
        and s.status <> 'canceled'
        and s.provider_canceled_at is null
        and s.cancel_at_period_end is false
    ) then
      raise exception using errcode = 'P0001',
        message = 'ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE';
    end if;

    if exists (
      select 1 from public.profiles as p
      where p.barbershop_id = v_shop
        and p.role = 'owner'
        and p.id <> p_user_id
    ) then
      raise exception using errcode = 'P0001',
        message = 'ACCOUNT_DELETION_OTHER_OWNER';
    end if;

    v_storage_prefix := v_shop::text;

    -- Agendamentos futuros não têm valor financeiro a reter.
    delete from public.appointments as a
    where a.barbershop_id = v_shop
      and a.start_at > pg_catalog.now()
      and a.status in ('scheduled', 'confirmed');

    -- Atendimentos restantes: cliente anonimizado, valor e comissão
    -- retidos sem identificação.
    update public.appointments as a
    set client_name = 'Cliente excluído',
        client_phone = '0000000000',
        barber_name = 'Profissional excluído',
        notes = null,
        updated_at = pg_catalog.now()
    where a.barbershop_id = v_shop;

    -- Fidelidade encerrada com a barbearia: nome, telefone e resumo
    -- do token dos clientes de selos são apagados, junto do livro de
    -- eventos, do programa e do histórico de passes aposentados.
    -- Selo não é valor fiscal a reter; os valores financeiros da
    -- operação seguem retidos anonimizados, como já era. Os passes
    -- salvos na Google Wallet são inativados pelo servidor antes
    -- desta função, enquanto endereço público e resumos ainda
    -- existem. Sem a migração 078, o histórico de aposentados não
    -- existe e esta parte simplesmente não se aplica.
    select pg_catalog.count(*)::integer into v_loyalty_cards_deleted
    from public.loyalty_cards
    where barbershop_id = v_shop;
    delete from public.loyalty_stamp_events where barbershop_id = v_shop;
    if pg_catalog.to_regclass('public.loyalty_wallet_retired_passes')
        is not null then
      execute 'delete from public.loyalty_wallet_retired_passes '
        || 'where barbershop_id = $1'
        using v_shop;
    end if;
    delete from public.loyalty_cards where barbershop_id = v_shop;
    delete from public.loyalty_programs where barbershop_id = v_shop;

    delete from public.message_dispatches where barbershop_id = v_shop;
    delete from public.message_opt_outs where barbershop_id = v_shop;
    delete from public.team_invitations where barbershop_id = v_shop;
    delete from public.platform_support_notes where barbershop_id = v_shop;
    delete from public.financial_audit_log where barbershop_id = v_shop;
    delete from public.barber_working_hours where barbershop_id = v_shop;
    delete from public.barber_time_off where barbershop_id = v_shop;

    -- Fechamentos: mantém só o total agregado, sem nomes nem históricos.
    update public.financial_month_closings as c
    set totals = pg_catalog.jsonb_build_object('totals', c.totals -> 'totals'),
        closed_by = null,
        reopened_by = null
    where c.barbershop_id = v_shop;

    update public.barber_advances as v
    set barber_name = 'Profissional excluído',
        description = 'Adiantamento',
        reversal_reason = null
    where v.barbershop_id = v_shop;

    update public.commission_payments as v
    set barber_name = 'Profissional excluído',
        note = null,
        reversal_reason = null
    where v.barbershop_id = v_shop;

    update public.barbers as b
    set name = 'Profissional excluído',
        active = false,
        photo_path = null,
        updated_at = pg_catalog.now()
    where b.barbershop_id = v_shop;

    -- Assinatura encerrada e desvinculada do provedor; o livro de
    -- cobranças retém valores e datas sem identificar a barbearia.
    update public.tenant_subscriptions as s
    set status = 'canceled',
        canceled_at = coalesce(s.canceled_at, pg_catalog.now()),
        asaas_customer_id = null,
        asaas_subscription_id = null,
        payment_method = null,
        cancel_at_period_end = false,
        cancellation_effective_at = null,
        pending_plan_code = null,
        pending_plan_kind = null,
        pending_plan_effective_at = null,
        proration_amount_cents = null,
        proration_payment_id = null,
        proration_invoice_url = null,
        provider_canceled_at = null,
        updated_at = pg_catalog.now()
    where s.barbershop_id = v_shop;

    -- Contas dos profissionais não são apagadas: só perdem o vínculo.
    update public.profiles as p
    set barber_id = null,
        barbershop_id = null,
        active = false,
        updated_at = pg_catalog.now()
    where p.barbershop_id = v_shop
      and p.id <> p_user_id;

    update public.barbershops as b
    set name = 'Barbearia excluída',
        slug = 'excluida-' || pg_catalog.replace(b.id::text, '-', ''),
        phone = null,
        address = null,
        logo_url = null,
        cover_image_url = null,
        description = null,
        instagram_url = null,
        whatsapp = null,
        business_hours = null,
        active = false,
        updated_at = pg_catalog.now()
    where b.id = v_shop;
  elsif v_profile.role = 'barber' and v_profile.barber_id is not null
        and v_shop is not null then
    v_storage_prefix := v_shop::text || '/barbers/' || v_profile.barber_id::text;

    delete from public.barber_working_hours
    where barber_id = v_profile.barber_id and barbershop_id = v_shop;
    delete from public.barber_time_off
    where barber_id = v_profile.barber_id and barbershop_id = v_shop;

    update public.appointments as a
    set barber_name = 'Profissional excluído',
        updated_at = pg_catalog.now()
    where a.barber_id = v_profile.barber_id
      and a.barbershop_id = v_shop;

    update public.barber_advances as v
    set barber_name = 'Profissional excluído',
        description = 'Adiantamento',
        reversal_reason = null
    where v.barber_id = v_profile.barber_id
      and v.barbershop_id = v_shop;

    update public.commission_payments as v
    set barber_name = 'Profissional excluído',
        note = null,
        reversal_reason = null
    where v.barber_id = v_profile.barber_id
      and v.barbershop_id = v_shop;

    update public.barbers as b
    set name = 'Profissional excluído',
        active = false,
        photo_path = null,
        updated_at = pg_catalog.now()
    where b.id = v_profile.barber_id
      and b.barbershop_id = v_shop;
  end if;

  -- Convites e trilhas ligados à pessoa, em qualquer papel.
  delete from public.team_invitations
  where created_by = p_user_id or accepted_by = p_user_id;

  -- Lançamentos de selos que a pessoa fez em barbearia que continua
  -- operando perdem o vínculo com ela; os cartões são da barbearia.
  update public.loyalty_stamp_events
  set created_by = null
  where created_by = p_user_id;

  update public.platform_support_notes
  set author_email = null
  where author_user_id = p_user_id;

  update public.platform_admin_audit_log
  set admin_email = null,
      metadata = '{}'::jsonb
  where admin_user_id = p_user_id;

  update public.profiles as p
  set display_name = null,
      active = false,
      updated_at = pg_catalog.now()
  where p.id = p_user_id;

  return pg_catalog.jsonb_build_object(
    'result', 'deleted',
    'role', v_profile.role,
    'storage_prefix', v_storage_prefix,
    'loyalty_cards_deleted', v_loyalty_cards_deleted
  );
end;
$$;

revoke all on function public.delete_own_account_data(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_own_account_data(uuid)
  to service_role;

comment on function public.delete_own_account_data(uuid) is
  'Servidor apenas: apaga ou anonimiza os dados da própria conta (055/063/079), incluindo cartões, eventos e programa de selos do proprietário e o histórico de passes aposentados quando presente, bloqueando recorrência viva sem cancelamento confirmado no provedor.';
