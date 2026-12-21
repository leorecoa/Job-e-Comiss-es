-- Integridade do saldo e idempotência do pagamento de comissão.
--
-- A migração 052 registrava o pagamento usando o saldo enviado pelo
-- cliente como teto e retrato. Esta migração substitui apenas a função
-- de registro: comissão e vales passam a ser somados no banco a partir
-- das fontes oficiais já persistidas (financial_records.commission_value
-- e barber_advances ativos), por barbearia da sessão, profissional e
-- período no fuso financeiro da barbearia. Os parâmetros de valor do
-- cliente são mantidos na assinatura por compatibilidade com o
-- aplicativo já publicado, mas são ignorados: o frontend não define o
-- saldo autorizado nem o retrato gravado.
--
-- Relação com o fechamento mensal: fechar o mês continua sendo
-- conferência, não pagamento, e não trava o registro de pagamento —
-- pagar depois de conferir é o fluxo natural. Ajustes retroativos em
-- atendimentos ou vales mudam o saldo recalculado para pagamentos
-- novos, sem reescrever pagamentos já registrados: o retrato de cada
-- pagamento preserva os valores do momento do registro e eventual
-- excedente aparece na tela como pago acima do saldo atual.
--
-- Idempotência: a repetição com a mesma chave devolve o registro
-- original somente quando o payload essencial é o mesmo (profissional,
-- período, valor, forma, data e observação); payload diferente com a
-- mesma chave é recusado. A trava consultiva pela chave serializa
-- chamadas concorrentes com a mesma chave mesmo em profissionais ou
-- períodos diferentes, e o conflito de unicidade devolve o original em
-- vez de erro cru.
--
-- Aplicação remota manual e separada: esta migração só entra em
-- produção com autorização explícita, depois de backup/exportação do
-- banco e das migrações 001-052. Sem ela, o aplicativo publicado segue
-- funcionando com a função anterior; nenhum dado é alterado por esta
-- migração, que apenas substitui a função de registro.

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

  -- Serializa primeiro pela chave de idempotência da barbearia (mesma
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

revoke all on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text)
  from public, anon;
grant execute on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text)
  to authenticated;

comment on function public.create_commission_payment(uuid, text, numeric, text, timestamptz, text, numeric, numeric, numeric, text) is
  'Registra pagamento de comissão do dono autenticado na própria barbearia, recalculando comissão, vales e saldo no banco a partir dos registros oficiais; parâmetros de valor do cliente são ignorados. Idempotência por barbearia com conferência do payload.';

-- Verificação somente leitura; todos os resultados devem ser true.
select
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.commission_payments'::regclass) as payments_rls,
  not has_table_privilege('anon', 'public.commission_payments', 'SELECT') as anon_payments_denied,
  not has_table_privilege('authenticated', 'public.commission_payments', 'INSERT') as client_payment_insert_denied,
  has_function_privilege('authenticated', 'public.create_commission_payment(uuid,text,numeric,text,timestamptz,text,numeric,numeric,numeric,text)', 'EXECUTE') as create_payment_executable,
  not has_function_privilege('anon', 'public.create_commission_payment(uuid,text,numeric,text,timestamptz,text,numeric,numeric,numeric,text)', 'EXECUTE') as anon_create_payment_denied;
