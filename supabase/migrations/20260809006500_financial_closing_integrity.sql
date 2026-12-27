-- Integridade do fechamento mensal e trava comum do mês financeiro.
--
-- O fechamento passa a ser gravado por funções dedicadas do banco:
-- barbearia e autor vêm da sessão, closed_by/closed_at e
-- reopened_by/reopened_at são do servidor, mês futuro e mês vazio são
-- recusados, o retrato enviado é conferido contra comissão, vales e
-- pagamentos oficiais do mês (retrato velho é recusado, nunca gravado)
-- e reabrir sem fechamento vigente é erro. A escrita direta do cliente
-- em financial_month_closings é revogada (inclusive exclusão sem
-- auditoria); a trilha passa a registrar também exclusão.
--
-- Trava comum: vale (criar/estornar), pagamento de comissão
-- (registrar/estornar), fechamento/reabertura e conclusão de
-- atendimento serializam pela mesma trava consultiva do mês financeiro
-- da barbearia, sempre antes das travas de idempotência. Concluir
-- atendimento em mês fechado é recusado no banco: é preciso reabrir o
-- mês antes, e a reabertura fica registrada.
--
-- Fuso financeiro: barbearia sem fuso configurado recebe
-- America/Sao_Paulo, o mesmo padrão que a tela e as funções já usavam,
-- para dia/mês do lançamento não dependerem do aparelho.
--
-- Aplicação remota manual e separada: só entra em produção com
-- autorização explícita, depois de backup lógico e das migrações
-- 001-064. Antes dela, o aplicativo publicado fecha e reabre pelo
-- caminho direto anterior e degrada com aviso, sem sucesso falso.

update public.barbershops
set financial_timezone = 'America/Sao_Paulo'
where financial_timezone is null;

create or replace function private.financial_month_of(
  p_barbershop_id uuid,
  p_instant timestamptz
)
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select pg_catalog.to_char(
    p_instant at time zone coalesce(
      (select shop.financial_timezone from public.barbershops shop
       where shop.id = p_barbershop_id),
      'America/Sao_Paulo'
    ),
    'YYYY-MM'
  );
$$;

create or replace function private.financial_month_lock(
  p_barbershop_id uuid,
  p_period_month text
)
returns void
language sql
security definer
set search_path = pg_catalog
as $$
  select pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'financial-month:' || p_barbershop_id::text || ':' || p_period_month, 0
    )
  );
$$;

revoke all on function private.financial_month_of(uuid, timestamptz)
  from public, anon, authenticated;
revoke all on function private.financial_month_lock(uuid, text)
  from public, anon, authenticated;

-- Vale: mesma função, com trava comum do mês e idempotência conferida.
create or replace function public.create_barber_advance(
  p_barber_id uuid,
  p_amount numeric,
  p_description text,
  p_occurred_at timestamptz,
  p_idempotency_key text
)
returns setof public.barber_advances
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_description text;
  v_advance public.barber_advances%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_FORBIDDEN';
  end if;

  if p_amount is null or p_amount <= 0 or p_amount > 9999999999.99 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_AMOUNT';
  end if;

  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_IDEMPOTENCY_KEY';
  end if;

  if p_occurred_at is null or p_occurred_at > now() + interval '1 day' then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DATE';
  end if;

  v_description := coalesce(nullif(trim(p_description), ''), 'Adiantamento');
  if length(v_description) > 200 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DESCRIPTION';
  end if;

  select * into v_barber
  from public.barbers
  where id = p_barber_id
    and barbershop_id = v_profile.barbershop_id
    and active = true
  limit 1;

  if v_barber.id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_BARBER_NOT_FOUND';
  end if;

  -- Trava comum do mês financeiro: vale, pagamento, fechamento e
  -- conclusão de atendimento do mesmo mês serializam nesta ordem
  -- (mês, depois idempotência), sem janela entre conferir e gravar.
  perform private.financial_month_lock(
    v_profile.barbershop_id,
    private.financial_month_of(v_profile.barbershop_id, p_occurred_at)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_profile.barbershop_id::text || ':advance-idempotency:' || p_idempotency_key, 0
    )
  );

  select * into v_advance
  from public.barber_advances
  where barbershop_id = v_profile.barbershop_id
    and idempotency_key = p_idempotency_key
  limit 1;

  if v_advance.id is not null then
    if v_advance.barber_id <> v_barber.id
       or v_advance.amount <> round(p_amount, 2)
       or v_advance.description <> v_description
       or v_advance.occurred_at <> p_occurred_at then
      raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_IDEMPOTENCY_CONFLICT';
    end if;
    return next v_advance;
    return;
  end if;

  if private.barber_advance_month_is_closed(v_profile.barbershop_id, p_occurred_at) then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_MONTH_CLOSED';
  end if;

  insert into public.barber_advances (
    barbershop_id, barber_id, barber_name, amount, description,
    occurred_at, idempotency_key, created_by
  ) values (
    v_profile.barbershop_id, v_barber.id, v_barber.name, round(p_amount, 2),
    v_description, p_occurred_at, p_idempotency_key, auth.uid()
  )
  on conflict (barbershop_id, idempotency_key) do nothing
  returning * into v_advance;

  if v_advance.id is null then
    select * into v_advance
    from public.barber_advances
    where barbershop_id = v_profile.barbershop_id
      and idempotency_key = p_idempotency_key
    limit 1;
  end if;

  return next v_advance;
end;
$$;

create or replace function public.reverse_barber_advance(
  p_advance_id uuid,
  p_reason text default null
)
returns setof public.barber_advances
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_advance public.barber_advances%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_FORBIDDEN';
  end if;

  if p_reason is not null and length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_INVALID_DESCRIPTION';
  end if;

  select * into v_advance
  from public.barber_advances
  where id = p_advance_id
    and barbershop_id = v_profile.barbershop_id
  limit 1;

  if v_advance.id is not null then
    perform private.financial_month_lock(
      v_profile.barbershop_id,
      private.financial_month_of(v_profile.barbershop_id, v_advance.occurred_at)
    );
    select * into v_advance
    from public.barber_advances
    where id = p_advance_id
      and barbershop_id = v_profile.barbershop_id
    limit 1
    for update;
  end if;

  if v_advance.id is null then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_NOT_FOUND';
  end if;

  if v_advance.status = 'reversed' then
    return next v_advance;
    return;
  end if;

  if private.barber_advance_month_is_closed(v_profile.barbershop_id, v_advance.occurred_at) then
    raise exception using errcode = 'P0001', message = 'BARBER_ADVANCE_MONTH_CLOSED';
  end if;

  update public.barber_advances
  set status = 'reversed',
      reversed_by = auth.uid(),
      reversed_at = now(),
      reversal_reason = nullif(trim(p_reason), '')
  where id = v_advance.id
  returning * into v_advance;

  return next v_advance;
end;
$$;

-- Pagamento de comissão: mesma função, com trava comum do mês.
create or replace function public.create_commission_payment(
  p_barber_id uuid,
  p_period_month text,
  p_amount_paid numeric,
  p_payment_method text,
  p_paid_at timestamptz,
  p_note text,
  p_commission_amount numeric,
  p_advances_amount numeric,
  p_balance_amount numeric,
  p_idempotency_key text
)
returns setof public.commission_payments
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_barber public.barbers%rowtype;
  v_payment public.commission_payments%rowtype;
  v_timezone text;
  v_commission numeric(12, 2);
  v_advances numeric(12, 2);
  v_balance numeric(12, 2);
  v_already_paid numeric(12, 2);
  v_note text;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_FORBIDDEN';
  end if;

  if p_period_month is null or p_period_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_PERIOD';
  end if;

  -- Valor pago em centavos exatos; os parâmetros de comissão, vales e
  -- saldo do cliente são ignorados de propósito (ver cabeçalho).
  if p_amount_paid is null or p_amount_paid <= 0 or p_amount_paid > 9999999999.99
     or round(p_amount_paid, 2) <> p_amount_paid then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_AMOUNT';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('pix', 'cash', 'bank_transfer', 'card', 'other') then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_METHOD';
  end if;

  if p_paid_at is null or p_paid_at > now() + interval '1 day' then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_DATE';
  end if;

  if p_note is not null and length(p_note) > 200 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_NOTE';
  end if;
  v_note := nullif(trim(p_note), '');

  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_IDEMPOTENCY_KEY';
  end if;

  -- Profissional vinculado por identificador à própria barbearia.
  -- Inativo também pode receber: o pagamento pode ser posterior ao
  -- desligamento, referente a um período já trabalhado. Profissional
  -- de outra barbearia não é encontrado neste escopo.
  select * into v_barber
  from public.barbers
  where id = p_barber_id
    and barbershop_id = v_profile.barbershop_id
  limit 1;

  if v_barber.id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_BARBER_NOT_FOUND';
  end if;

  -- Trava comum do mês financeiro primeiro (mesma ordem do vale, do
  -- fechamento e da conclusão), para o saldo recalculado não correr
  -- com lançamento ou fechamento simultâneo do mesmo mês.
  perform private.financial_month_lock(v_profile.barbershop_id, p_period_month);

  -- Serializa depois pela chave de idempotência da barbearia (mesma
  -- chave em qualquer profissional/período) e depois pelo escopo do
  -- pagamento, sempre nesta ordem para não inverter travas.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_profile.barbershop_id::text || ':idempotency:' || p_idempotency_key,
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      v_profile.barbershop_id::text || ':' || v_barber.id::text || ':' || p_period_month,
      0
    )
  );

  select * into v_payment
  from public.commission_payments
  where barbershop_id = v_profile.barbershop_id
    and idempotency_key = p_idempotency_key
  limit 1;

  if v_payment.id is not null then
    if v_payment.barber_id <> v_barber.id
       or v_payment.period_month <> p_period_month
       or v_payment.amount_paid <> round(p_amount_paid, 2)
       or v_payment.payment_method <> p_payment_method
       or v_payment.paid_at <> p_paid_at
       or v_payment.note is distinct from v_note then
      raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_IDEMPOTENCY_CONFLICT';
    end if;
    return next v_payment;
    return;
  end if;

  -- Saldo oficial recalculado no banco, no fuso financeiro da
  -- barbearia (mesmo padrão da migração 051 quando não configurado).
  select coalesce(shop.financial_timezone, 'America/Sao_Paulo') into v_timezone
  from public.barbershops shop
  where shop.id = v_profile.barbershop_id;

  select coalesce(sum(record.commission_value), 0) into v_commission
  from public.financial_records record
  where record.barbershop_id = v_profile.barbershop_id
    and record.barber_id = v_barber.id
    and pg_catalog.to_char(record.completed_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  select coalesce(sum(advance.amount), 0) into v_advances
  from public.barber_advances advance
  where advance.barbershop_id = v_profile.barbershop_id
    and advance.barber_id = v_barber.id
    and advance.status = 'active'
    and pg_catalog.to_char(advance.occurred_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  v_balance := round(v_commission - v_advances, 2);

  select coalesce(sum(amount_paid), 0) into v_already_paid
  from public.commission_payments
  where barbershop_id = v_profile.barbershop_id
    and barber_id = v_barber.id
    and period_month = p_period_month
    and status = 'paid';

  if v_balance <= 0 or round(v_already_paid + p_amount_paid, 2) > v_balance then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_EXCEEDS_BALANCE';
  end if;

  insert into public.commission_payments (
    barbershop_id, barber_id, barber_name, period_month,
    commission_amount, advances_amount, balance_amount, amount_paid,
    payment_method, paid_at, note, idempotency_key, created_by
  ) values (
    v_profile.barbershop_id, v_barber.id, v_barber.name, p_period_month,
    round(v_commission, 2), round(v_advances, 2),
    v_balance, round(p_amount_paid, 2),
    p_payment_method, p_paid_at, v_note,
    p_idempotency_key, auth.uid()
  )
  on conflict (barbershop_id, idempotency_key) do nothing
  returning * into v_payment;

  if v_payment.id is null then
    -- Concorrência residual: devolve o original se o payload confere.
    select * into v_payment
    from public.commission_payments
    where barbershop_id = v_profile.barbershop_id
      and idempotency_key = p_idempotency_key
    limit 1;

    if v_payment.id is null
       or v_payment.barber_id <> v_barber.id
       or v_payment.period_month <> p_period_month
       or v_payment.amount_paid <> round(p_amount_paid, 2)
       or v_payment.payment_method <> p_payment_method
       or v_payment.paid_at <> p_paid_at
       or v_payment.note is distinct from v_note then
      raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_IDEMPOTENCY_CONFLICT';
    end if;
  end if;

  return next v_payment;
end;
$$;

create or replace function public.reverse_commission_payment(
  p_payment_id uuid,
  p_reason text default null
)
returns setof public.commission_payments
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_payment public.commission_payments%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_FORBIDDEN';
  end if;

  if p_reason is not null and length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_INVALID_NOTE';
  end if;

  select * into v_payment
  from public.commission_payments
  where id = p_payment_id
    and barbershop_id = v_profile.barbershop_id
  limit 1;

  if v_payment.id is not null then
    perform private.financial_month_lock(
      v_profile.barbershop_id, v_payment.period_month
    );
    select * into v_payment
    from public.commission_payments
    where id = p_payment_id
      and barbershop_id = v_profile.barbershop_id
    limit 1
    for update;
  end if;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'COMMISSION_PAYMENT_NOT_FOUND';
  end if;

  if v_payment.status = 'reversed' then
    return next v_payment;
    return;
  end if;

  update public.commission_payments
  set status = 'reversed',
      reversed_by = auth.uid(),
      reversed_at = now(),
      reversal_reason = nullif(trim(p_reason), '')
  where id = v_payment.id
  returning * into v_payment;

  return next v_payment;
end;
$$;

create or replace function public.close_financial_month(
  p_period_month text,
  p_totals jsonb
)
returns setof public.financial_month_closings
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_closing public.financial_month_closings%rowtype;
  v_timezone text;
  v_commission numeric(12, 2);
  v_advances numeric(12, 2);
  v_paid numeric(12, 2);
  v_records bigint;
  v_advance_count bigint;
  v_payment_count bigint;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_FORBIDDEN';
  end if;

  if p_period_month is null or p_period_month !~ '^\d{4}-(0[1-9]|1[0-2])$'
     or p_totals is null or pg_catalog.jsonb_typeof(p_totals) <> 'object' then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_INVALID_PERIOD';
  end if;

  perform private.financial_month_lock(v_profile.barbershop_id, p_period_month);

  if p_period_month > private.financial_month_of(v_profile.barbershop_id, now()) then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_FUTURE_MONTH';
  end if;

  select * into v_closing
  from public.financial_month_closings
  where barbershop_id = v_profile.barbershop_id
    and period_month = p_period_month
  limit 1
  for update;

  -- Fechar de novo um mês já fechado devolve o retrato gravado
  -- (clique duplo e repetição não reescrevem o fechamento).
  if v_closing.id is not null and v_closing.reopened_at is null then
    return next v_closing;
    return;
  end if;

  select coalesce(shop.financial_timezone, 'America/Sao_Paulo') into v_timezone
  from public.barbershops shop
  where shop.id = v_profile.barbershop_id;

  select coalesce(sum(record.commission_value), 0), count(*)
    into v_commission, v_records
  from public.financial_records record
  where record.barbershop_id = v_profile.barbershop_id
    and pg_catalog.to_char(record.completed_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  select coalesce(sum(advance.amount), 0), count(*)
    into v_advances, v_advance_count
  from public.barber_advances advance
  where advance.barbershop_id = v_profile.barbershop_id
    and advance.status = 'active'
    and pg_catalog.to_char(advance.occurred_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  select coalesce(sum(payment.amount_paid), 0), count(*)
    into v_paid, v_payment_count
  from public.commission_payments payment
  where payment.barbershop_id = v_profile.barbershop_id
    and payment.period_month = p_period_month
    and payment.status = 'paid';

  if v_records = 0 and v_advance_count = 0 and v_payment_count = 0 then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_EMPTY_MONTH';
  end if;

  -- O retrato precisa bater com os registros oficiais do mês; tela
  -- desatualizada fecha nada e recebe orientação para atualizar.
  if pg_catalog.jsonb_typeof(p_totals -> 'totals') is distinct from 'object'
     or abs(coalesce((p_totals #>> '{totals,commission}')::numeric, -1) - round(v_commission, 2)) > 0.05
     or abs(coalesce((p_totals #>> '{totals,vales}')::numeric, -1) - round(v_advances, 2)) > 0.05
     or abs(coalesce((p_totals #>> '{totals,balance}')::numeric, -1)
            - round(v_commission - v_advances, 2)) > 0.05
     or abs(coalesce((p_totals #>> '{totals,paid}')::numeric, -1) - round(v_paid, 2)) > 0.05 then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_STALE_TOTALS';
  end if;

  insert into public.financial_month_closings (
    barbershop_id, period_month, totals, closed_by, closed_at,
    reopened_by, reopened_at
  ) values (
    v_profile.barbershop_id, p_period_month, p_totals, auth.uid(), now(),
    null, null
  )
  on conflict (barbershop_id, period_month) do update
    set totals = excluded.totals,
        closed_by = excluded.closed_by,
        closed_at = excluded.closed_at,
        reopened_by = null,
        reopened_at = null
  returning * into v_closing;

  return next v_closing;
end;
$$;

create or replace function public.reopen_financial_month(
  p_period_month text
)
returns setof public.financial_month_closings
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_profile public.profiles%rowtype;
  v_closing public.financial_month_closings%rowtype;
begin
  if auth.uid() is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_UNAUTHENTICATED';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid() and active = true
  limit 1;

  if v_profile.id is null or v_profile.role <> 'owner' or v_profile.barbershop_id is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_FORBIDDEN';
  end if;

  if p_period_month is null or p_period_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_INVALID_PERIOD';
  end if;

  perform private.financial_month_lock(v_profile.barbershop_id, p_period_month);

  update public.financial_month_closings
  set reopened_by = auth.uid(),
      reopened_at = now()
  where barbershop_id = v_profile.barbershop_id
    and period_month = p_period_month
    and reopened_at is null
  returning * into v_closing;

  if v_closing.id is null then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_NOT_CLOSED';
  end if;

  return next v_closing;
end;
$$;

revoke all on function public.close_financial_month(text, jsonb)
  from public, anon;
revoke all on function public.reopen_financial_month(text)
  from public, anon;
grant execute on function public.close_financial_month(text, jsonb)
  to authenticated;
grant execute on function public.reopen_financial_month(text)
  to authenticated;

comment on function public.close_financial_month(text, jsonb) is
  'Fecha o mês do dono autenticado na própria barbearia, com autor e instante do servidor, recusando mês futuro, mês vazio e retrato divergente dos registros oficiais.';
comment on function public.reopen_financial_month(text) is
  'Reabre mês fechado da própria barbearia com autor e instante do servidor; sem fechamento vigente é erro.';

-- Escrita direta do cliente no fechamento deixa de existir: fechar e
-- reabrir passam pelas funções acima e exclusão não é permitida.
drop policy if exists financial_month_closings_owner_all_own_barbershop
  on public.financial_month_closings;
create policy financial_month_closings_owner_read_own_barbershop
  on public.financial_month_closings for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner');
revoke insert, update, delete on table public.financial_month_closings
  from authenticated;

-- Auditoria do fechamento cobre também exclusão (linha antiga).
create or replace function private.audit_financial_month_closing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_row public.financial_month_closings%rowtype;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  insert into public.financial_audit_log (barbershop_id, actor_id, action, entity, entity_id, details)
  values (
    v_row.barbershop_id,
    auth.uid(),
    case
      when tg_op = 'INSERT' then 'month_closed'
      when tg_op = 'DELETE' then 'month_closing_deleted'
      when new.reopened_at is not null and old.reopened_at is null then 'month_reopened'
      else 'month_closing_updated'
    end,
    'financial_month_closings',
    v_row.id::text,
    pg_catalog.jsonb_build_object('period_month', v_row.period_month, 'totals', v_row.totals)
  );
  return v_row;
end;
$$;

drop trigger if exists financial_month_closings_audit
  on public.financial_month_closings;
create trigger financial_month_closings_audit
  after insert or update or delete on public.financial_month_closings
  for each row execute function private.audit_financial_month_closing();

-- Concluir atendimento em mês fechado exige reabertura registrada.
create or replace function private.guard_financial_record_month_closed()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_period_month text;
begin
  v_period_month := private.financial_month_of(new.barbershop_id, new.completed_at);
  perform private.financial_month_lock(new.barbershop_id, v_period_month);
  if exists (
    select 1
    from public.financial_month_closings closing
    where closing.barbershop_id = new.barbershop_id
      and closing.period_month = v_period_month
      and closing.reopened_at is null
  ) then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_MONTH_CLOSED';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_financial_record_month_closed()
  from public, anon, authenticated;

drop trigger if exists financial_records_month_closed_guard
  on public.financial_records;
create trigger financial_records_month_closed_guard
  before insert on public.financial_records
  for each row execute function private.guard_financial_record_month_closed();


-- Verificação somente leitura; todos os resultados devem ser true.
select
  (select count(*) = 0 from public.barbershops where financial_timezone is null)
    as financial_timezone_backfilled,
  has_function_privilege('authenticated', 'public.close_financial_month(text,jsonb)', 'EXECUTE')
    as close_month_executable,
  has_function_privilege('authenticated', 'public.reopen_financial_month(text)', 'EXECUTE')
    as reopen_month_executable,
  not has_function_privilege('anon', 'public.close_financial_month(text,jsonb)', 'EXECUTE')
    as anon_close_month_denied,
  not has_table_privilege('authenticated', 'public.financial_month_closings', 'INSERT')
    as client_closing_insert_denied,
  not has_table_privilege('authenticated', 'public.financial_month_closings', 'UPDATE')
    as client_closing_update_denied,
  not has_table_privilege('authenticated', 'public.financial_month_closings', 'DELETE')
    as client_closing_delete_denied,
  has_table_privilege('authenticated', 'public.financial_month_closings', 'SELECT')
    as client_closing_read_allowed;
