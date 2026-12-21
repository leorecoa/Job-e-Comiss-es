-- Exclusão da própria conta (LGPD e exigência das lojas de aplicativo).
--
-- Uma única função transacional, executável apenas pelo servidor
-- (service_role), que apaga ou anonimiza os dados do usuário autenticado
-- sem deixar órfãos entre tenants e sem apagar registros financeiros que
-- precisam ser retidos. A exclusão do usuário de autenticação é feita
-- depois, pelo endpoint do servidor, via API administrativa do Auth; o
-- perfil e o papel de plataforma caem por cascata nesse momento.
--
-- Desenho por papel:
-- * Profissional: vínculo, foto, jornada e folgas são removidos; o
--   registro do profissional e os retratos de nome em atendimentos,
--   vales e pagamentos de comissão são anonimizados. Os dados dos
--   clientes da barbearia permanecem, porque são da operação da
--   barbearia, não da conta do profissional.
-- * Proprietário: além do acima para toda a equipe, agendamentos
--   futuros são apagados, clientes dos atendimentos restantes são
--   anonimizados, convites, mensagens, telefones de opt-out, notas de
--   suporte e trilha financeira da barbearia são apagados, os perfis
--   dos profissionais são desvinculados (as contas deles não são
--   apagadas) e a barbearia é desativada e anonimizada. Valores de
--   atendimentos, comissões, vales, pagamentos e o livro de cobranças
--   da assinatura são retidos anonimizados para obrigações fiscais e
--   trabalhistas.
-- * Assinatura ativa no provedor ou outro proprietário vinculado
--   bloqueiam a exclusão com código estável, sem apagar nada.
--
-- A função é idempotente: repetir a chamada depois de uma falha parcial
-- do endpoint (arquivos ou Auth) conclui o mesmo estado.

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
    if exists (
      select 1 from public.tenant_subscriptions as s
      where s.barbershop_id = v_shop
        and s.status in ('active', 'paused')
        and s.asaas_subscription_id is not null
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
    'storage_prefix', v_storage_prefix
  );
end;
$$;

revoke all on function public.delete_own_account_data(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_own_account_data(uuid)
  to service_role;

comment on function public.delete_own_account_data(uuid) is
  'Servidor apenas: apaga ou anonimiza os dados da própria conta (profissional ou proprietário) em uma transação, retendo valores financeiros anonimizados; a exclusão do Auth é feita pelo endpoint depois.';
