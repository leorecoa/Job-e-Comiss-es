-- 058: bloqueio suave de escrita por entitlement da assinatura.
--
-- Até aqui o bloqueio suave (042/045/057) recusava apenas agendamento
-- novo (público, do dono e do barbeiro). Com a assinatura cancelada,
-- bloqueada ou com o teste vencido além da tolerância de 3 dias, ainda
-- era possível editar/reagendar/reativar agendamento, concluir
-- atendimento gerando financeiro, lançar/estornar vales e pagamentos
-- de comissão, fechar/reabrir o mês e alterar barbeiros, serviços e
-- horários: o bloqueio era furável pela escrita operacional.
--
-- Esta migração fecha a escrita no banco, por gatilhos nas tabelas
-- operacionais, valendo para RPC e para escrita direta autorizada por
-- RLS. A leitura não muda: agenda, financeiro e cadastros continuam
-- visíveis. Teste válido, assinatura ativa, tolerância de 3 dias
-- (past_due) e parceira fundadora (active sem período) escrevem
-- normalmente. Recusa estável: BILLING_WRITE_PAUSED.
--
-- Exceções deliberadas, sem criar valor nem agendamento futuro:
-- - cancelar ou marcar falta em agendamento existente, sem alterar
--   nenhum outro campo;
-- - salvar a aparência da barbearia sem mudar horários nem o passo da
--   agenda (business_hours/slot_step_minutes);
-- - servidor (service_role): cobrança, suporte da plataforma e
--   exclusão de conta seguem operando;
-- - acesso administrativo direto ao banco sem sessão de usuário
--   (migração/manutenção), que já exige privilégio de banco.
-- Reativar agendamento cancelado para data futura é escrita comum e
-- recusa como as demais enquanto a assinatura estiver pausada.

begin;

-- Fonte única da decisão de escrita: o estado efetivo já calculado
-- para o agendamento novo (043). Sem assinatura registrada o estado é
-- unassigned e a escrita pausa, como o agendamento novo desde a 057.
create function private.assert_tenant_write_entitlement(p_barbershop_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_effective text;
begin
  if p_barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BILLING_WRITE_PAUSED';
  end if;

  select private.effective_subscription_status(
    s.status, s.trial_started_at, s.trial_ends_at,
    s.current_period_ends_at, s.grace_until, pg_catalog.clock_timestamp())
  into v_effective
  from (values (p_barbershop_id)) as tenant(id)
  left join public.tenant_subscriptions as s on s.barbershop_id = tenant.id;

  if v_effective not in ('trial', 'active', 'past_due') then
    raise exception using errcode = 'P0001', message = 'BILLING_WRITE_PAUSED';
  end if;
end;
$$;

revoke execute on function private.assert_tenant_write_entitlement(uuid)
  from public, anon, authenticated, service_role;

comment on function private.assert_tenant_write_entitlement(uuid) is
  'Recusa escrita operacional com BILLING_WRITE_PAUSED fora de teste válido, assinatura ativa e tolerância de 3 dias. Parceira fundadora é active sem período e não pausa; sem assinatura pausa. Leitura não passa por aqui.';

create function private.enforce_billing_write_entitlement()
returns trigger
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  v_barbershop_id uuid;
begin
  -- Servidor e manutenção direta do banco não são escrita do usuário.
  if auth.role() = 'service_role'
    or (auth.uid() is null and auth.role() is null
      and current_user in ('postgres', 'supabase_admin')) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_table_name = 'barbershops' then
    -- Só horários pausam nesta tabela; aparência e contatos seguem.
    if tg_op = 'UPDATE'
      and new.business_hours is not distinct from old.business_hours
      and new.slot_step_minutes is not distinct from old.slot_step_minutes then
      return new;
    end if;
    v_barbershop_id := new.id;
  elsif tg_op = 'DELETE' then
    v_barbershop_id := old.barbershop_id;
  else
    v_barbershop_id := new.barbershop_id;
  end if;

  -- Cancelar ou marcar falta, sem tocar em nenhum outro campo, não
  -- cria valor nem ocupa agenda futura: continua permitido. Os campos
  -- de agendamento só são lidos nesta tabela (gatilho genérico).
  if tg_table_name = 'appointments' and tg_op = 'UPDATE' then
    if old.status in ('scheduled', 'confirmed')
      and new.status in ('cancelled', 'no_show')
      and new.barbershop_id is not distinct from old.barbershop_id
      and new.barber_id is not distinct from old.barber_id
      and new.barber_name is not distinct from old.barber_name
      and new.service_id is not distinct from old.service_id
      and new.service_type is not distinct from old.service_type
      and new.service_value is not distinct from old.service_value
      and new.commission_rate is not distinct from old.commission_rate
      and new.client_name is not distinct from old.client_name
      and new.client_phone is not distinct from old.client_phone
      and new.start_at is not distinct from old.start_at
      and new.end_at is not distinct from old.end_at
      and new.notes is not distinct from old.notes
      and new.financial_record_id is not distinct from old.financial_record_id then
      return new;
    end if;
  end if;

  perform private.assert_tenant_write_entitlement(v_barbershop_id);
  -- Mover registro entre barbearias exige direito nas duas pontas.
  if tg_op = 'UPDATE' and tg_table_name <> 'barbershops' then
    if old.barbershop_id is distinct from new.barbershop_id then
      perform private.assert_tenant_write_entitlement(old.barbershop_id);
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke execute on function private.enforce_billing_write_entitlement()
  from public, anon, authenticated, service_role;

comment on function private.enforce_billing_write_entitlement() is
  'Gatilho do bloqueio suave de escrita (058): vale para RPC e escrita direta. Cancelar/marcar falta sem outra alteração e salvar aparência sem mudar horários continuam; service_role e manutenção direta do banco não pausam.';

-- Agendamento: editar, reagendar, reativar, concluir e excluir pausam;
-- criar já recusava nas RPCs e recusa aqui também em escrita direta.
create trigger appointments_billing_write_entitlement_before
before insert or update or delete on public.appointments
for each row execute function private.enforce_billing_write_entitlement();

-- Conclusão financeira e registros financeiros.
create trigger financial_records_billing_write_entitlement_before
before insert or update or delete on public.financial_records
for each row execute function private.enforce_billing_write_entitlement();

-- Vales: lançar e estornar.
create trigger barber_advances_billing_write_entitlement_before
before insert or update or delete on public.barber_advances
for each row execute function private.enforce_billing_write_entitlement();

-- Pagamentos de comissão: registrar e estornar.
create trigger commission_payments_billing_write_entitlement_before
before insert or update or delete on public.commission_payments
for each row execute function private.enforce_billing_write_entitlement();

-- Fechamento mensal: fechar e reabrir.
create trigger financial_month_closings_billing_write_entitlement_before
before insert or update or delete on public.financial_month_closings
for each row execute function private.enforce_billing_write_entitlement();

-- Cadastros: barbeiros, serviços e horários do profissional.
create trigger barbers_billing_write_entitlement_before
before insert or update or delete on public.barbers
for each row execute function private.enforce_billing_write_entitlement();

create trigger services_billing_write_entitlement_before
before insert or update or delete on public.services
for each row execute function private.enforce_billing_write_entitlement();

create trigger barber_working_hours_billing_write_entitlement_before
before insert or update or delete on public.barber_working_hours
for each row execute function private.enforce_billing_write_entitlement();

create trigger barber_time_off_billing_write_entitlement_before
before insert or update or delete on public.barber_time_off
for each row execute function private.enforce_billing_write_entitlement();

-- Horários de funcionamento e passo da agenda da barbearia.
create trigger barbershops_billing_write_entitlement_before
before update of business_hours, slot_step_minutes on public.barbershops
for each row execute function private.enforce_billing_write_entitlement();

commit;
