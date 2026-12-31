-- Conferência de valor do webhook pendente, estorno de ciclo antigo
-- e livro da cobrança proporcional (073).
--
-- O que muda:
-- * billing_webhook_events ganha payment_id/amount_cents: o evento que
--   chega antes de a assinatura ser gravada guarda a cobrança e o
--   valor bruto, e a reaplicação (billing_upsert_subscription) passa
--   os dois para billing_apply_webhook_event conferir o valor contra
--   o preço do plano (downgrade agendado pelo vencimento) antes de
--   ativar. Abaixo do preço não ativa, gera pendência value_mismatch
--   e resultado ignored_value_mismatch; sem valor gravado não ativa,
--   gera pendência value_missing e resultado pending_reconciliation.
-- * Estorno/chargeback cujo vencimento é anterior ao início do
--   período vigente, com a assinatura ativa e o período cobrindo,
--   gera só a pendência de reconciliação, sem rebaixar quem já pagou
--   a renovação. Estorno do ciclo vigente mantém o comportamento da
--   migração 063 (past_due com tolerância de 3 dias).
-- * billing_record_charge localiza a barbearia também pela cobrança
--   proporcional gravada no agendamento (proration_payment_id) e
--   pelo evento já casado, para a cobrança avulsa da diferença
--   proporcional entrar no livro. O corpo do webhook continua sem
--   escolher o tenant.
-- * A constraint de resultado do evento passa a aceitar
--   pending_reconciliation, já usado pela migração 063 para estorno
--   parcial e da diferença proporcional.
--
-- Compatibilidade: billing_apply_webhook_event ganha
-- p_payment_id/p_amount_cents com padrão nulo; a assinatura antiga de
-- 5 argumentos é removida e a chamada antiga continua válida pelos
-- padrões. O código publicado antes desta migração degrada para a
-- chamada antiga sem sucesso falso; nenhuma cobrança real é criada,
-- ativada ou alterada por esta migração e nenhum cadastro é apagado.

begin;

alter table public.billing_webhook_events
  add column payment_id text
    check (payment_id is null
      or payment_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  add column amount_cents integer
    check (amount_cents is null
      or (amount_cents >= 0 and amount_cents <= 100000000));

comment on column public.billing_webhook_events.payment_id is
  'Cobrança do provedor informada no evento (073), para conferir valor e reconciliar o pendente. Sem payload bruto.';
comment on column public.billing_webhook_events.amount_cents is
  'Valor bruto da cobrança em centavos informado no evento (073): a reaplicação do pendente confere contra o preço do plano antes de ativar.';

alter table public.billing_webhook_events
  drop constraint if exists billing_webhook_events_result_valid;
alter table public.billing_webhook_events
  add constraint billing_webhook_events_result_valid check (
    result in ('processed', 'processed_noop', 'pending_unknown_subscription',
      'ignored_unknown_subscription', 'ignored_tenant_mismatch',
      'ignored_event', 'ignored_canceled', 'ignored_stale_event',
      'ignored_value_mismatch', 'pending_reconciliation')
  );

drop function if exists public.billing_apply_webhook_event(
  text, text, text, text, date);

create function public.billing_apply_webhook_event(
  p_event_id text,
  p_event_type text,
  p_asaas_subscription_id text,
  p_external_reference text,
  p_due_date date,
  p_payment_id text default null,
  p_amount_cents integer default null
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_sub public.tenant_subscriptions%rowtype;
  v_existing public.billing_webhook_events%rowtype;
  v_result text;
  v_inserted text;
  v_attempts integer := 1;
  v_due timestamptz;
  v_period_start timestamptz;
  v_external_shop uuid;
  v_event_shop uuid;
  v_expected_cents integer;
begin
  if p_event_id is null or p_event_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_event_type is null or p_event_type !~ '^[A-Z][A-Z0-9_]{0,63}$'
    or (p_payment_id is not null
      and p_payment_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_amount_cents is not null
      and (p_amount_cents < 0 or p_amount_cents > 100000000)) then
    raise exception using errcode = 'P0001', message = 'BILLING_WEBHOOK_EVENT_INVALID';
  end if;

  -- Reserva o evento. Resultado final repetido = duplicado sem efeito;
  -- pendente (ou ignorado-desconhecido da versão antiga) reprocessa.
  insert into public.billing_webhook_events (
    event_id, event_type, asaas_subscription_id, result,
    due_date, external_reference, attempts, last_seen_at,
    payment_id, amount_cents
  ) values (
    p_event_id, p_event_type,
    case when p_asaas_subscription_id ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_asaas_subscription_id else null end,
    'pending_unknown_subscription',
    p_due_date,
    case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
      then p_external_reference else null end,
    1, v_now, p_payment_id, p_amount_cents
  )
  on conflict (event_id) do nothing
  returning event_id into v_inserted;

  if v_inserted is null then
    select e.* into v_existing
    from public.billing_webhook_events as e
    where e.event_id = p_event_id
    for update;

    v_attempts := v_existing.attempts + 1;
    update public.billing_webhook_events as e
    set attempts = v_attempts,
        last_seen_at = v_now,
        due_date = coalesce(p_due_date, e.due_date),
        external_reference = coalesce(
          case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
            then p_external_reference else null end,
          e.external_reference),
        payment_id = coalesce(p_payment_id, e.payment_id),
        amount_cents = coalesce(p_amount_cents, e.amount_cents)
    where e.event_id = p_event_id;

    if v_existing.result not in (
      'pending_unknown_subscription', 'ignored_unknown_subscription'
    ) then
      return pg_catalog.jsonb_build_object(
        'result', 'duplicate', 'attempts', v_attempts);
    end if;
    -- Pendente: cai no processamento abaixo com os dados do reenvio
    -- (ou os gravados, se o reenvio vier sem vencimento/referência).
    p_due_date := coalesce(p_due_date, v_existing.due_date);
    p_external_reference := coalesce(p_external_reference, v_existing.external_reference);
    p_asaas_subscription_id := coalesce(
      p_asaas_subscription_id, v_existing.asaas_subscription_id);
    -- Reaplicação do pendente confere o valor gravado na chegada,
    -- mesmo quando quem reaplica não informa valor (073).
    p_payment_id := coalesce(p_payment_id, v_existing.payment_id);
    p_amount_cents := coalesce(p_amount_cents, v_existing.amount_cents);
  end if;

  -- externalReference só vira tenant se for o uuid de uma barbearia real;
  -- nunca escolhe o tenant da transição (quem escolhe é o id da assinatura).
  if p_external_reference ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    select b.id into v_external_shop
    from public.barbershops as b
    where b.id = p_external_reference::uuid;
  end if;

  if p_asaas_subscription_id is null
    or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    v_result := 'pending_unknown_subscription';
    v_event_shop := v_external_shop;
  else
    select s.* into v_sub
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id
    for update;

    if not found then
      -- Assinatura antiga após reassinar: a barbearia já tem outra
      -- assinatura vigente gravada, então este evento é velho, não pendente.
      -- (Na corrida de gravação, a linha atual ainda é a cancelada/ausente,
      -- e o evento fica pendente até o upsert reaplicar.)
      if v_external_shop is not null and exists (
        select 1
        from public.tenant_subscriptions as s
        where s.barbershop_id = v_external_shop
          and s.asaas_subscription_id is distinct from p_asaas_subscription_id
          and s.status in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused')
      ) then
        v_result := 'ignored_stale_event';
      else
        v_result := 'pending_unknown_subscription';
      end if;
      v_event_shop := v_external_shop;
    elsif p_external_reference is not null
      and p_external_reference <> v_sub.barbershop_id::text then
      v_result := 'ignored_tenant_mismatch';
      v_event_shop := null;
    elsif p_event_type in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
      v_event_shop := v_sub.barbershop_id;
      -- Conferência de valor também na reaplicação do pendente (073):
      -- o preço esperado é o do plano da assinatura, com o downgrade
      -- agendado valendo pelo vencimento (mesma regra da leitura do
      -- servidor). Sem valor gravado ou abaixo do preço, não ativa.
      if p_amount_cents is not null then
        select expected.price_cents into v_expected_cents
        from public.commercial_plans as expected
        where expected.code = case
          when v_sub.pending_plan_kind = 'downgrade_renewal'
            and v_sub.pending_plan_code is not null
            and p_due_date is not null
            and v_sub.pending_plan_effective_at is not null
            and p_due_date >= v_sub.pending_plan_effective_at::date
          then v_sub.pending_plan_code
          else private.effective_plan_code(
            v_sub.plan_code, v_sub.pending_plan_code,
            v_sub.pending_plan_kind, v_sub.pending_plan_effective_at,
            v_now)
        end;
      end if;
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      elsif p_amount_cents is null then
        perform private.billing_insert_reconciliation_pending(
          'value_missing', p_event_id, p_payment_id,
          p_asaas_subscription_id, v_sub.barbershop_id, null, null);
        v_result := 'pending_reconciliation';
      elsif v_expected_cents is null or v_expected_cents <= 0
        or p_amount_cents < v_expected_cents then
        perform private.billing_insert_reconciliation_pending(
          'value_mismatch', p_event_id, p_payment_id,
          p_asaas_subscription_id, v_sub.barbershop_id,
          v_expected_cents, p_amount_cents);
        v_result := 'ignored_value_mismatch';
      else
        v_due := coalesce(p_due_date::timestamptz, v_now);
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at >= v_due + interval '20 days' then
          -- CONFIRMED e depois RECEIVED da mesma cobrança: período já cobre.
          v_result := 'processed_noop';
        elsif v_sub.status = 'past_due'
          and v_sub.grace_until is not null
          and v_sub.grace_until > v_due + interval '1 month' + interval '3 days' then
          -- Pagamento de ciclo antigo não quita a tolerância de ciclo mais
          -- novo: mantém past_due em vez de liberar como se estivesse em dia.
          v_result := 'ignored_stale_event';
        else
          v_period_start := case
            when v_sub.status = 'active'
              and v_sub.current_period_ends_at is not null
              and v_sub.current_period_ends_at > v_due
              then v_sub.current_period_ends_at
            else v_due
          end;
          update public.tenant_subscriptions as s
          set status = 'active',
              current_period_started_at = v_period_start,
              current_period_ends_at = v_period_start + interval '1 month',
              grace_until = case when s.cancel_at_period_end
                then v_period_start + interval '1 month' + interval '3 days'
                else null end,
              -- Downgrade agendado vira o plano menor quando a renovação
              -- já chegou na data efetiva; pagamento antecipado da
              -- renovação não antecipa a perda do teto já pago (059).
              plan_code = case
                when s.pending_plan_kind = 'downgrade_renewal'
                  and s.pending_plan_code is not null
                  and v_now >= s.pending_plan_effective_at
                then s.pending_plan_code else s.plan_code end,
              pending_plan_code = case
                when (s.pending_plan_kind = 'downgrade_renewal'
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_code end,
              pending_plan_kind = case
                when (s.pending_plan_kind = 'downgrade_renewal'
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_kind end,
              pending_plan_effective_at = case
                when (s.pending_plan_kind = 'downgrade_renewal'
                    and v_now >= s.pending_plan_effective_at)
                  or (s.pending_plan_kind = 'upgrade_proration'
                    and s.pending_plan_effective_at <= v_period_start)
                then null else s.pending_plan_effective_at end,
              proration_amount_cents = case
                when s.pending_plan_kind = 'upgrade_proration'
                  and s.pending_plan_effective_at <= v_period_start
                then null else s.proration_amount_cents end,
              proration_invoice_url = case
                when s.pending_plan_kind = 'upgrade_proration'
                  and s.pending_plan_effective_at <= v_period_start
                then null else s.proration_invoice_url end,
              -- Cobrança já emitida paga depois do cancelamento agendado
              -- estende o acesso pago e move o fim do cancelamento para
              -- o novo período, sem reabrir a recorrência (059).
              cancellation_effective_at = case when s.cancel_at_period_end
                then v_period_start + interval '1 month'
                else s.cancellation_effective_at end,
              canceled_at = case when s.cancel_at_period_end
                then s.canceled_at else null end,
              data_retention_until = case when s.cancel_at_period_end
                then v_period_start + interval '1 month' + interval '30 days'
                else null end,
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
          v_result := 'processed';
        end if;
      end if;
    elsif p_event_type = 'PAYMENT_OVERDUE' then
      v_event_shop := v_sub.barbershop_id;
      if v_sub.status = 'canceled' then
        v_result := 'ignored_canceled';
      elsif v_sub.cancel_at_period_end
        and coalesce(p_due_date::timestamptz, v_sub.cancellation_effective_at)
          >= v_sub.cancellation_effective_at then
        -- Sem renovação depois do cancelamento agendado: vencimento da
        -- data efetiva em diante não rebaixa o período já pago (059).
        v_event_shop := v_sub.barbershop_id;
        v_result := 'processed_noop';
      else
        v_due := coalesce(p_due_date::timestamptz,
          v_sub.current_period_ends_at, v_sub.trial_ends_at, v_now);
        if v_sub.status = 'active'
          and v_sub.current_period_ends_at is not null
          and v_sub.current_period_ends_at > v_due then
          -- Período pago já passa deste vencimento: vencimento antigo/fora
          -- de ordem não rebaixa quem já pagou.
          v_result := 'ignored_stale_event';
        elsif v_sub.status = 'trialing'
          and v_sub.trial_ends_at is not null
          and v_sub.trial_ends_at > v_due then
          -- Teste ainda vigente depois deste vencimento: evento velho.
          v_result := 'ignored_stale_event';
        elsif v_sub.status = 'past_due'
          and v_sub.grace_until is not null
          and v_sub.grace_until >= v_due + interval '3 days' then
          v_result := 'processed_noop';
        else
          update public.tenant_subscriptions as s
          set status = 'past_due',
              grace_until = v_due + interval '3 days',
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
          v_result := 'processed';
        end if;
      end if;
    elsif p_event_type in (
      'PAYMENT_REFUNDED', 'PAYMENT_RECEIVED_IN_CASH_UNDONE',
      'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE'
    ) then
      -- Estorno ou chargeback de cobrança da assinatura (063): o
      -- período pago deixou de estar pago. A assinatura volta a
      -- inadimplente com a tolerância de 3 dias e bloqueio suave
      -- depois, sem apagar histórico, e a pendência de reconciliação
      -- fica registrada para conferência manual. Cancelamento já
      -- agendado tem o fim antecipado para agora, com a mesma
      -- tolerância. Assinatura já cancelada não muda de estado.
      v_event_shop := v_sub.barbershop_id;
      perform private.billing_insert_reconciliation_pending(
        case when p_event_type like '%CHARGEBACK%'
          then 'chargeback' else 'refund' end,
        p_event_id, p_payment_id, p_asaas_subscription_id,
        v_sub.barbershop_id, null, p_amount_cents);
      if v_sub.status = 'canceled' then
        v_result := 'processed_noop';
      elsif p_due_date is not null
        and v_sub.status = 'active'
        and v_sub.current_period_started_at is not null
        and p_due_date < v_sub.current_period_started_at::date
        and v_sub.current_period_ends_at is not null
        and v_sub.current_period_ends_at > v_now then
        -- Estorno/chargeback de ciclo antigo (073): o período vigente
        -- já está pago e cobrindo, então só fica a pendência de
        -- reconciliação acima, sem rebaixar quem pagou a renovação.
        v_result := 'pending_reconciliation';
      else
        update public.tenant_subscriptions as s
        set status = 'past_due',
            grace_until = least(
              coalesce(s.grace_until, v_now + interval '3 days'),
              v_now + interval '3 days'),
            cancellation_effective_at = case
              when s.cancel_at_period_end
                then least(s.cancellation_effective_at, v_now)
              else s.cancellation_effective_at end,
            updated_at = v_now
        where s.barbershop_id = v_sub.barbershop_id
        returning s.* into v_sub;
        v_result := 'processed';
      end if;
    elsif p_event_type in (
      'PAYMENT_PARTIALLY_REFUNDED', 'PAYMENT_REFUND_IN_PROGRESS',
      'PAYMENT_AWAITING_CHARGEBACK_REVERSAL'
    ) then
      -- Estorno parcial, estorno em processamento ou reversão de
      -- chargeback a caminho: sem mudança automática de estado, com
      -- pendência de reconciliação registrada (063).
      v_event_shop := v_sub.barbershop_id;
      perform private.billing_insert_reconciliation_pending(
        case when p_event_type like '%CHARGEBACK%'
          then 'chargeback' else 'refund' end,
        p_event_id, p_payment_id, p_asaas_subscription_id,
        v_sub.barbershop_id, null, p_amount_cents);
      v_result := 'pending_reconciliation';
    elsif p_event_type = 'PAYMENT_DELETED' then
      -- Excluir uma cobrança não encerra a assinatura nem pausa a agenda.
      v_event_shop := v_sub.barbershop_id;
      v_result := 'processed_noop';
    elsif p_event_type in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
      v_event_shop := v_sub.barbershop_id;
      if v_sub.cancel_at_period_end then
        -- Recorrência encerrada pelo cancelamento agendado: o acesso
        -- segue até o fim do teste/período pago, depois tolerância e
        -- bloqueio pelas datas já gravadas (059).
        v_result := 'processed_noop';
      elsif v_sub.status = 'canceled' and v_sub.canceled_at is not null then
        v_result := 'processed_noop';
      else
        update public.tenant_subscriptions as s
          set status = 'canceled',
              canceled_at = coalesce(s.canceled_at, v_now),
              data_retention_until = coalesce(s.canceled_at, v_now) + interval '30 days',
              grace_until = null,
              updated_at = v_now
          where s.barbershop_id = v_sub.barbershop_id
          returning s.* into v_sub;
        v_result := 'processed';
      end if;
    else
      v_event_shop := v_sub.barbershop_id;
      v_result := 'ignored_event';
    end if;
  end if;

  update public.billing_webhook_events as e
  set result = v_result,
      barbershop_id = v_event_shop,
      due_date = coalesce(p_due_date, e.due_date),
      external_reference = coalesce(
        case when p_external_reference ~ '^[A-Za-z0-9_-]{1,128}$'
          then p_external_reference else null end,
        e.external_reference),
      payment_id = coalesce(p_payment_id, e.payment_id),
      amount_cents = coalesce(p_amount_cents, e.amount_cents),
      last_seen_at = v_now
  where e.event_id = p_event_id;

  return pg_catalog.jsonb_build_object(
    'result', v_result,
    'status', case when v_event_shop is not null
        and v_result in ('processed', 'processed_noop', 'ignored_canceled',
          'ignored_stale_event')
      then v_sub.status else null end,
    'attempts', v_attempts
  );
end;
$$;

create or replace function public.billing_upsert_subscription(
  p_barbershop_id uuid, p_plan_code text, p_status text,
  p_trial_started_at timestamptz, p_trial_ends_at timestamptz,
  p_current_period_started_at timestamptz, p_current_period_ends_at timestamptz,
  p_payment_method text, p_asaas_customer_id text, p_asaas_subscription_id text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  v_plan record;
  v_active_barbers integer;
  v_existing public.tenant_subscriptions%rowtype;
  v_row public.tenant_subscriptions%rowtype;
  v_pending record;
begin
  if p_barbershop_id is null
    or p_plan_code is null
    or p_status is null or p_status not in ('pending', 'trialing', 'active', 'past_due', 'blocked', 'paused')
    or p_payment_method is null or p_payment_method not in ('pix', 'credit_card')
    or p_asaas_customer_id is null or p_asaas_customer_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_asaas_subscription_id is null or p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$' then
    raise exception using errcode = 'P0001', message = 'BILLING_SUBSCRIPTION_INVALID';
  end if;

  select pl.code, pl.price_cents, pl.max_barbers into v_plan
  from public.commercial_plans as pl
  where pl.code = p_plan_code
  for share;
  if not found or v_plan.price_cents is null or v_plan.price_cents <= 0 then
    raise exception using errcode = 'P0001', message = 'BILLING_PLAN_NOT_SELLABLE';
  end if;

  select pg_catalog.count(*)::integer into v_active_barbers
  from public.barbers as bb
  where bb.barbershop_id = p_barbershop_id and bb.active is true;
  if v_plan.max_barbers is not null and v_active_barbers > v_plan.max_barbers then
    raise exception using errcode = 'P0001', message = 'BILLING_BARBER_LIMIT_EXCEEDED';
  end if;

  -- Trava os pendentes antes da assinatura (mesma ordem de trava do
  -- webhook: evento -> assinatura), evitando deadlock na corrida.
  perform 1
  from public.billing_webhook_events as e
  where e.asaas_subscription_id = p_asaas_subscription_id
    and e.result in ('pending_unknown_subscription', 'ignored_unknown_subscription')
  order by e.processed_at, e.event_id
  for update;

  -- Parceira fundadora nunca é convertida por esta gravação; conversão
  -- só por ato administrativo.
  select s.* into v_existing
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id
  for update;
  if found and v_existing.plan_code = 'founding_partner' then
    raise exception using errcode = 'P0001', message = 'BILLING_FOUNDING_PARTNER';
  end if;

  insert into public.tenant_subscriptions as s (
    barbershop_id, plan_code, status,
    trial_started_at, trial_ends_at,
    current_period_started_at, current_period_ends_at,
    grace_until, canceled_at, data_retention_until,
    payment_method, asaas_customer_id, asaas_subscription_id
  ) values (
    p_barbershop_id, p_plan_code, p_status,
    p_trial_started_at, p_trial_ends_at,
    p_current_period_started_at, p_current_period_ends_at,
    null, null, null,
    p_payment_method, p_asaas_customer_id, p_asaas_subscription_id
  )
  on conflict (barbershop_id) do update set
    plan_code = excluded.plan_code,
    status = excluded.status,
    trial_started_at = excluded.trial_started_at,
    trial_ends_at = excluded.trial_ends_at,
    current_period_started_at = excluded.current_period_started_at,
    current_period_ends_at = excluded.current_period_ends_at,
    grace_until = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
        and excluded.status in ('trialing', 'active') then null
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
        then s.grace_until
      else s.grace_until end,
    -- Assinatura nova no provedor (reassinatura ou desfazer cancelamento
    -- recriando a recorrência) limpa cancelamento/troca agendados (059).
    -- Gravação da mesma assinatura (forma de pagamento) preserva tudo.
    canceled_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.canceled_at end,
    data_retention_until = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.data_retention_until end,
    cancel_at_period_end = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then false else s.cancel_at_period_end end,
    cancellation_effective_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.cancellation_effective_at end,
    pending_plan_code = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_code end,
    pending_plan_kind = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_kind end,
    pending_plan_effective_at = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.pending_plan_effective_at end,
    proration_amount_cents = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.proration_amount_cents end,
    proration_invoice_url = case
      when s.asaas_subscription_id is distinct from excluded.asaas_subscription_id
      then null else s.proration_invoice_url end,
    payment_method = excluded.payment_method,
    asaas_customer_id = excluded.asaas_customer_id,
    asaas_subscription_id = excluded.asaas_subscription_id,
    updated_at = pg_catalog.clock_timestamp()
  returning s.* into v_row;

  -- A assinatura gravada encerra a reserva da tentativa (057).
  delete from public.billing_subscribe_reservations as r
  where r.barbershop_id = p_barbershop_id;

  -- Reaplica pendentes desta assinatura (webhook antes da gravação), na
  -- ordem de chegada, com a cobrança e o valor gravados no pendente
  -- para a conferência de valor antes de ativar (073). Cada
  -- reaplicação passa pelas mesmas guardas de ordem/idempotência;
  -- evento de outro tenant continua sem aplicar.
  for v_pending in
    select e.event_id, e.event_type, e.external_reference, e.due_date,
      e.payment_id, e.amount_cents
    from public.billing_webhook_events as e
    where e.asaas_subscription_id = p_asaas_subscription_id
      and e.result in ('pending_unknown_subscription', 'ignored_unknown_subscription')
    order by e.processed_at, e.event_id
  loop
    perform public.billing_apply_webhook_event(
      v_pending.event_id,
      v_pending.event_type,
      p_asaas_subscription_id,
      v_pending.external_reference,
      v_pending.due_date,
      v_pending.payment_id,
      v_pending.amount_cents
    );
  end loop;

  select s.* into v_row
  from public.tenant_subscriptions as s
  where s.barbershop_id = p_barbershop_id;

  return pg_catalog.jsonb_build_object(
    'status', v_row.status,
    'plan_code', v_row.plan_code,
    'payment_method', v_row.payment_method,
    'trial_ends_at', v_row.trial_ends_at,
    'current_period_ends_at', v_row.current_period_ends_at
  );
end;
$function$;

create or replace function public.billing_record_charge(
  p_event_id text,
  p_asaas_payment_id text,
  p_asaas_subscription_id text,
  p_external_reference text,
  p_provider_status text,
  p_gross_cents integer,
  p_net_cents integer,
  p_due_date date,
  p_paid_date date,
  p_billing_type text,
  p_source text
)
returns jsonb
language plpgsql volatile security definer
set search_path = pg_catalog
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_shop uuid;
  v_subscription_id text;
  v_status text;
  v_existing public.billing_charges%rowtype;
  v_fee integer;
begin
  if p_asaas_payment_id is null
    or p_asaas_payment_id !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_provider_status is null
    or p_provider_status !~ '^[A-Z][A-Z0-9_]{0,39}$'
    or p_gross_cents is null or p_gross_cents < 0
    or (p_net_cents is not null and (p_net_cents < 0 or p_net_cents > p_gross_cents))
    or p_source is null or p_source not in ('webhook', 'reconciliation')
    or (p_event_id is not null and p_event_id !~ '^[A-Za-z0-9_-]{1,128}$')
    or (p_asaas_subscription_id is not null
      and p_asaas_subscription_id !~ '^[A-Za-z0-9_-]{1,128}$') then
    raise exception using errcode = 'P0001', message = 'BILLING_CHARGE_INVALID';
  end if;

  -- O tenant vem da assinatura gravada; a referência externa só confere.
  if p_asaas_subscription_id is not null then
    select s.barbershop_id into v_shop
    from public.tenant_subscriptions as s
    where s.asaas_subscription_id = p_asaas_subscription_id;
  end if;
  -- Cobrança avulsa da diferença proporcional (073): sem assinatura
  -- vinculada no payload, a barbearia é a do agendamento que gravou
  -- esta cobrança, nunca a referência externa do corpo.
  if v_shop is null then
    select s.barbershop_id, s.asaas_subscription_id
      into v_shop, v_subscription_id
    from public.tenant_subscriptions as s
    where s.proration_payment_id = p_asaas_payment_id;
  end if;
  -- Evento já aplicado e casado com a barbearia (ex.: cobrança
  -- proporcional excluída, que limpa a ligação do agendamento):
  -- o tenant gravado no evento, conferido com a cobrança, localiza
  -- a linha sem o corpo escolher o tenant.
  if v_shop is null and p_event_id is not null then
    select e.barbershop_id, e.asaas_subscription_id
      into v_shop, v_subscription_id
    from public.billing_webhook_events as e
    where e.event_id = p_event_id
      and e.barbershop_id is not null
      and e.result not in ('pending_unknown_subscription',
        'ignored_unknown_subscription', 'ignored_tenant_mismatch')
      and (e.payment_id is null or e.payment_id = p_asaas_payment_id)
      and (p_asaas_subscription_id is null
        or e.asaas_subscription_id is null
        or e.asaas_subscription_id = p_asaas_subscription_id);
  end if;
  if v_shop is null then
    return pg_catalog.jsonb_build_object('result', 'unmatched_subscription');
  end if;
  if p_external_reference is not null
    and p_external_reference <> v_shop::text then
    return pg_catalog.jsonb_build_object('result', 'ignored_tenant_mismatch');
  end if;

  v_status := case p_provider_status
    when 'PENDING' then 'pending'
    when 'CONFIRMED' then 'confirmed'
    when 'RECEIVED' then 'received'
    when 'RECEIVED_IN_CASH' then 'received'
    when 'OVERDUE' then 'overdue'
    when 'REFUNDED' then 'refunded'
    when 'REFUND_REQUESTED' then 'refunded'
    when 'CHARGEBACK_REQUESTED' then 'chargeback'
    when 'CHARGEBACK_DISPUTE' then 'chargeback'
    when 'DELETED' then 'deleted'
    else 'other'
  end;
  v_fee := case when p_net_cents is null then null
    else p_gross_cents - p_net_cents end;

  select c.* into v_existing
  from public.billing_charges as c
  where c.asaas_payment_id = p_asaas_payment_id
  for update;

  if found then
    if v_existing.barbershop_id <> v_shop then
      return pg_catalog.jsonb_build_object('result', 'ignored_tenant_mismatch');
    end if;
    if p_event_id is not null and v_existing.last_event_id = p_event_id then
      return pg_catalog.jsonb_build_object('result', 'duplicate');
    end if;
    if private.billing_charge_status_rank(v_status)
      < private.billing_charge_status_rank(v_existing.status) then
      return pg_catalog.jsonb_build_object('result', 'ignored_stale_status');
    end if;
    update public.billing_charges as c
    set provider_status = p_provider_status,
        status = v_status,
        gross_cents = p_gross_cents,
        net_cents = coalesce(p_net_cents, c.net_cents),
        fee_cents = coalesce(v_fee, c.fee_cents),
        refunded_cents = case when v_status = 'refunded'
          then coalesce(c.refunded_cents, p_gross_cents)
          else c.refunded_cents end,
        due_date = coalesce(p_due_date, c.due_date),
        paid_date = coalesce(p_paid_date, c.paid_date),
        billing_type = coalesce(p_billing_type, c.billing_type),
        asaas_subscription_id = coalesce(p_asaas_subscription_id,
          c.asaas_subscription_id, v_subscription_id),
        source = p_source,
        last_event_id = coalesce(p_event_id, c.last_event_id),
        updated_at = v_now
    where c.id = v_existing.id;
    return pg_catalog.jsonb_build_object('result', 'updated');
  end if;

  insert into public.billing_charges (
    barbershop_id, asaas_payment_id, asaas_subscription_id,
    provider_status, status, gross_cents, net_cents, fee_cents,
    refunded_cents, due_date, paid_date, billing_type, source, last_event_id
  ) values (
    v_shop, p_asaas_payment_id,
    coalesce(p_asaas_subscription_id, v_subscription_id),
    p_provider_status, v_status, p_gross_cents, p_net_cents, v_fee,
    case when v_status = 'refunded' then p_gross_cents else null end,
    p_due_date, p_paid_date, p_billing_type, p_source, p_event_id
  );
  return pg_catalog.jsonb_build_object('result', 'recorded');
end;
$$;

revoke all on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer)
  to service_role;

revoke all on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated;
grant execute on function public.billing_upsert_subscription(uuid, text, text, timestamptz, timestamptz, timestamptz, timestamptz, text, text, text) to service_role;

revoke all on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text)
  to service_role;

comment on function public.billing_apply_webhook_event(
  text, text, text, text, date, text, integer) is
  'Webhook da assinatura (046/059/063/073): transições idempotentes por evento, conferência de valor também na reaplicação do pendente, estorno de ciclo antigo só com pendência e estorno do ciclo vigente voltando a inadimplente com tolerância.';
comment on function public.billing_record_charge(text, text, text, text, text, integer, integer, date, date, text, text) is
  'Servidor apenas: registra cobrança do provedor no livro, derivando a barbearia da assinatura gravada, da cobrança proporcional do agendamento ou do evento já casado (073), idempotente por cobrança/evento e sem regredir estado por evento fora de ordem.';

commit;
