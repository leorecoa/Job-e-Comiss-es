-- 081: validação completa do retrato do fechamento mensal.
--
-- A migração 065 confere apenas quatro totais do retrato enviado pelo
-- cliente (comissão, vales, saldo e pago, com tolerância de cinco
-- centavos). Linhas por profissional, atendimentos, base, pendente e
-- os históricos de pagamentos e vales gravados no fechamento não eram
-- conferidos: um retrato com os quatro totais certos e o restante
-- divergente era gravado e passava a ser exibido e exportado como
-- conferência do mês.
--
-- Esta migração substitui somente public.close_financial_month:
--
-- - Forma exata do retrato: conjunto fechado de campos no nível
--   superior, em cada linha, nos totais e em cada item dos históricos
--   (campo faltante ou desconhecido recusa), tipos conferidos sem
--   conversão de texto para número, período do retrato igual ao mês
--   fechado, valores monetários em centavos (artefato de ponto
--   flutuante do cliente abaixo de um milésimo é aceito e comparado
--   pelo centavo), atendimentos inteiros e faixas válidas. Forma
--   inválida recusa com FINANCIAL_CLOSING_INVALID_SNAPSHOT, sem o
--   erro de conversão que a comparação anterior podia produzir.
-- - Coerência interna: saldo de cada linha é comissão menos vales,
--   pendente de cada linha é o saldo menos o pago sem ficar negativo
--   e cada total é a soma das linhas.
-- - Igualdade com os registros oficiais do mês, no fuso financeiro da
--   barbearia: atendimentos e base de financial_records, comissão,
--   vales ativos, pago e pendente, linhas por profissional
--   reagrupadas pelo nome exibido no retrato (o retrato não guarda o
--   identificador do profissional) com a mesma quantidade de linhas
--   que o agrupamento oficial produz, e os históricos de pagamentos
--   (todos os registros do período, pagos e estornados, com nome,
--   valor, forma, instante, situação e observação) e de vales ativos
--   (nome, valor, descrição e instante) como multiconjuntos: item
--   faltante, excedente, duplicado ou alterado recusa. Divergência de
--   valor recusa com FINANCIAL_CLOSING_STALE_TOTALS, o mesmo código
--   que a tela já traduz como orientação para atualizar a página.
--
-- Nada mais muda: trava comum do mês, mês futuro, mês vazio, mês já
-- fechado devolvendo o retrato gravado, autor e instante do servidor,
-- reabertura, escrita direta revogada e auditoria seguem como na 065.
-- Nenhum dado existente é alterado e fechamentos já gravados continuam
-- legíveis como estão.
--
-- Degradação segura: o aplicativo publicado já envia o retrato
-- completo neste formato, então antes desta migração ele fecha pela
-- validação da 065 e depois dela o mesmo retrato atual continua
-- fechando; retrato desatualizado ou malformado é recusado com aviso
-- claro e nada é gravado, nunca sucesso falso. Cliente antigo que
-- receba o código novo de forma inválida cai na mensagem genérica de
-- falha do fechamento, também sem gravar.
--
-- Aplicação remota manual e separada: só entra em produção com
-- autorização explícita, depois de backup lógico e das migrações
-- 001-080. Rollback: restaurar a definição de close_financial_month
-- da migração 065 e remover a função auxiliar de forma; nenhum dado
-- precisa ser desfeito.

begin;

-- Forma do retrato: campos, tipos e faixas, sem conferir valores
-- contra o banco. Devolve falso em vez de levantar erro de conversão.
create or replace function private.financial_closing_snapshot_well_formed(
  p_totals jsonb,
  p_period_month text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog
as $$
declare
  v_item jsonb;
  v_key text;
  v_value numeric;
begin
  if p_totals is null or pg_catalog.jsonb_typeof(p_totals) <> 'object' then
    return false;
  end if;
  if (select coalesce(pg_catalog.array_agg(k order by k), array[]::text[])
      from pg_catalog.jsonb_object_keys(p_totals) k)
     <> array['paymentsHistory', 'periodMonth', 'rows', 'totals', 'valesHistory'] then
    return false;
  end if;
  if pg_catalog.jsonb_typeof(p_totals -> 'periodMonth') <> 'string'
     or p_totals ->> 'periodMonth' <> p_period_month
     or pg_catalog.jsonb_typeof(p_totals -> 'rows') <> 'array'
     or pg_catalog.jsonb_typeof(p_totals -> 'totals') <> 'object'
     or pg_catalog.jsonb_typeof(p_totals -> 'paymentsHistory') <> 'array'
     or pg_catalog.jsonb_typeof(p_totals -> 'valesHistory') <> 'array' then
    return false;
  end if;

  -- Totais: atendimentos inteiros e valores em centavos.
  v_item := p_totals -> 'totals';
  if (select coalesce(pg_catalog.array_agg(k order by k), array[]::text[])
      from pg_catalog.jsonb_object_keys(v_item) k)
     <> array['balance', 'base', 'commission', 'paid', 'pending', 'services', 'vales'] then
    return false;
  end if;
  foreach v_key in array array['services', 'base', 'commission', 'vales', 'balance', 'paid', 'pending']
  loop
    if pg_catalog.jsonb_typeof(v_item -> v_key) <> 'number' then
      return false;
    end if;
    v_value := (v_item ->> v_key)::numeric;
    if pg_catalog.abs(v_value) > 999999999999999 then
      return false;
    end if;
    if v_key = 'services' then
      if v_value < 0 or v_value <> pg_catalog.trunc(v_value) then
        return false;
      end if;
    elsif pg_catalog.abs(v_value - pg_catalog.round(v_value, 2)) > 0.001 then
      return false;
    elsif v_key <> 'balance' and v_value < -0.001 then
      return false;
    end if;
  end loop;

  -- Linhas por profissional.
  for v_item in select value from pg_catalog.jsonb_array_elements(p_totals -> 'rows')
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or (select coalesce(pg_catalog.array_agg(k order by k), array[]::text[])
           from pg_catalog.jsonb_object_keys(v_item) k)
          <> array['balance', 'base', 'commission', 'paid', 'pending',
                    'professional', 'services', 'vales']
       or pg_catalog.jsonb_typeof(v_item -> 'professional') <> 'string'
       or pg_catalog.length(v_item ->> 'professional') = 0 then
      return false;
    end if;
    foreach v_key in array array['services', 'base', 'commission', 'vales', 'balance', 'paid', 'pending']
    loop
      if pg_catalog.jsonb_typeof(v_item -> v_key) <> 'number' then
        return false;
      end if;
      v_value := (v_item ->> v_key)::numeric;
      if pg_catalog.abs(v_value) > 999999999999999 then
        return false;
      end if;
      if v_key = 'services' then
        if v_value < 0 or v_value <> pg_catalog.trunc(v_value) then
          return false;
        end if;
      elsif pg_catalog.abs(v_value - pg_catalog.round(v_value, 2)) > 0.001 then
        return false;
      elsif v_key <> 'balance' and v_value < -0.001 then
        return false;
      end if;
    end loop;
  end loop;

  -- Histórico de pagamentos do período, pagos e estornados.
  for v_item in select value from pg_catalog.jsonb_array_elements(p_totals -> 'paymentsHistory')
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or (select coalesce(pg_catalog.array_agg(k order by k), array[]::text[])
           from pg_catalog.jsonb_object_keys(v_item) k)
          <> array['amountPaid', 'barberName', 'note', 'paidAt',
                    'paymentMethod', 'status']
       or pg_catalog.jsonb_typeof(v_item -> 'barberName') <> 'string'
       or pg_catalog.length(v_item ->> 'barberName') = 0
       or pg_catalog.jsonb_typeof(v_item -> 'amountPaid') <> 'number'
       or pg_catalog.jsonb_typeof(v_item -> 'paymentMethod') <> 'string'
       or v_item ->> 'paymentMethod' not in
          ('Pix', 'Dinheiro', 'Transferência', 'Cartão', 'Outro')
       or pg_catalog.jsonb_typeof(v_item -> 'paidAt') <> 'string'
       or v_item ->> 'paidAt' !~
          '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$'
       or pg_catalog.jsonb_typeof(v_item -> 'status') <> 'string'
       or v_item ->> 'status' not in ('paid', 'reversed')
       or (pg_catalog.jsonb_typeof(v_item -> 'note') <> 'null'
           and (pg_catalog.jsonb_typeof(v_item -> 'note') <> 'string'
                or pg_catalog.length(v_item ->> 'note') > 200)) then
      return false;
    end if;
    v_value := (v_item ->> 'amountPaid')::numeric;
    if v_value <= 0
       or pg_catalog.abs(v_value - pg_catalog.round(v_value, 2)) > 0.001 then
      return false;
    end if;
    begin
      perform (v_item ->> 'paidAt')::timestamptz;
    exception when others then
      return false;
    end;
  end loop;

  -- Histórico de vales ativos do mês.
  for v_item in select value from pg_catalog.jsonb_array_elements(p_totals -> 'valesHistory')
  loop
    if pg_catalog.jsonb_typeof(v_item) <> 'object'
       or (select coalesce(pg_catalog.array_agg(k order by k), array[]::text[])
           from pg_catalog.jsonb_object_keys(v_item) k)
          <> array['barberName', 'description', 'timestamp', 'value']
       or pg_catalog.jsonb_typeof(v_item -> 'barberName') <> 'string'
       or pg_catalog.length(v_item ->> 'barberName') = 0
       or pg_catalog.jsonb_typeof(v_item -> 'value') <> 'number'
       or pg_catalog.jsonb_typeof(v_item -> 'description') <> 'string'
       or pg_catalog.length(pg_catalog.btrim(v_item ->> 'description')) = 0
       or pg_catalog.length(v_item ->> 'description') > 200
       or pg_catalog.jsonb_typeof(v_item -> 'timestamp') <> 'number' then
      return false;
    end if;
    v_value := (v_item ->> 'value')::numeric;
    if v_value <= 0
       or pg_catalog.abs(v_value - pg_catalog.round(v_value, 2)) > 0.001 then
      return false;
    end if;
    v_value := (v_item ->> 'timestamp')::numeric;
    if v_value <= 0 or v_value >= 253402300800000
       or v_value <> pg_catalog.trunc(v_value) then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

revoke all on function private.financial_closing_snapshot_well_formed(jsonb, text)
  from public, anon, authenticated, service_role;

comment on function private.financial_closing_snapshot_well_formed(jsonb, text) is
  'Forma exata do retrato do fechamento mensal: campos fechados, tipos, período e valores em centavos, sem conferir os valores contra os registros oficiais.';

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
  v_records bigint;
  v_advance_count bigint;
  v_payment_count bigint;
  v_matches boolean;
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

  if not private.financial_closing_snapshot_well_formed(p_totals, p_period_month) then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_INVALID_SNAPSHOT';
  end if;

  select coalesce(shop.financial_timezone, 'America/Sao_Paulo') into v_timezone
  from public.barbershops shop
  where shop.id = v_profile.barbershop_id;

  select count(*) into v_records
  from public.financial_records record
  where record.barbershop_id = v_profile.barbershop_id
    and pg_catalog.to_char(record.completed_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  select count(*) into v_advance_count
  from public.barber_advances advance
  where advance.barbershop_id = v_profile.barbershop_id
    and advance.status = 'active'
    and pg_catalog.to_char(advance.occurred_at at time zone v_timezone, 'YYYY-MM') = p_period_month;

  select count(*) into v_payment_count
  from public.commission_payments payment
  where payment.barbershop_id = v_profile.barbershop_id
    and payment.period_month = p_period_month;

  if v_records = 0 and v_advance_count = 0 and v_payment_count = 0 then
    raise exception using errcode = 'P0001', message = 'FINANCIAL_CLOSING_EMPTY_MONTH';
  end if;

  -- Coerência interna e igualdade com os registros oficiais do mês:
  -- linhas, totais e históricos precisam ser o retrato atual da tela,
  -- não apenas quatro totais próximos.
  with official_records as (
    select record.id, record.barber_id, record.service_value,
           record.commission_value, record.completed_at,
           appointment.barber_name
    from public.financial_records record
    join public.appointments appointment
      on appointment.id = record.appointment_id
     and appointment.barbershop_id = record.barbershop_id
    where record.barbershop_id = v_profile.barbershop_id
      and pg_catalog.to_char(record.completed_at at time zone v_timezone, 'YYYY-MM')
          = p_period_month
  ),
  official_advances as (
    select advance.id, advance.barber_id, advance.barber_name,
           advance.amount, advance.description, advance.occurred_at
    from public.barber_advances advance
    where advance.barbershop_id = v_profile.barbershop_id
      and advance.status = 'active'
      and pg_catalog.to_char(advance.occurred_at at time zone v_timezone, 'YYYY-MM')
          = p_period_month
  ),
  official_payments as (
    select payment.id, payment.barber_id, payment.barber_name,
           payment.amount_paid, payment.payment_method, payment.paid_at,
           payment.status, payment.note
    from public.commission_payments payment
    where payment.barbershop_id = v_profile.barbershop_id
      and payment.period_month = p_period_month
  ),
  record_keys as (
    select case when record.barber_id is not null
             then 'id:' || record.barber_id::text
             else 'name:' || case when record.barber_name = ''
                               then 'Desconhecido' else record.barber_name end
           end as row_key,
           (pg_catalog.array_agg(
              case when record.barber_name = ''
                then 'Desconhecido' else record.barber_name end
              order by record.completed_at desc, record.id asc))[1] as professional,
           count(*) as services,
           sum(record.service_value) as base,
           sum(record.commission_value) as commission
    from official_records record
    group by 1
  ),
  vale_keys as (
    select 'id:' || advance.barber_id::text as row_key,
           (pg_catalog.array_agg(advance.barber_name
              order by advance.occurred_at desc, advance.id asc))[1] as professional,
           sum(advance.amount) as vales
    from official_advances advance
    group by advance.barber_id
  ),
  summary_keys as (
    select coalesce(record_key.row_key, vale_key.row_key) as row_key,
           coalesce(record_key.professional, vale_key.professional) as professional,
           coalesce(record_key.services, 0) as services,
           coalesce(record_key.base, 0) as base,
           coalesce(record_key.commission, 0) as commission,
           coalesce(vale_key.vales, 0) as vales,
           coalesce(record_key.commission, 0) - coalesce(vale_key.vales, 0) as balance
    from record_keys record_key
    full join vale_keys vale_key on vale_key.row_key = record_key.row_key
  ),
  paid_by_barber as (
    select payment.barber_id,
           (pg_catalog.array_agg(payment.barber_name
              order by payment.paid_at desc, payment.id asc))[1] as professional,
           sum(payment.amount_paid) as paid
    from official_payments payment
    where payment.status = 'paid'
    group by payment.barber_id
  ),
  summary_rows as (
    select summary.professional, summary.services, summary.base,
           summary.commission, summary.vales, summary.balance,
           case when summary.row_key like 'id:%'
             then coalesce((select paid.paid from paid_by_barber paid
                            where paid.barber_id
                                  = pg_catalog.substr(summary.row_key, 4)::uuid), 0)
             else coalesce((select sum(payment.amount_paid)
                            from official_payments payment
                            where payment.status = 'paid'
                              and pg_catalog.lower(pg_catalog.btrim(payment.barber_name))
                                  = pg_catalog.lower(pg_catalog.btrim(summary.professional))
                              and not exists (
                                select 1 from summary_keys other
                                where other.row_key
                                      = 'id:' || payment.barber_id::text)), 0)
           end as paid
    from summary_keys summary
  ),
  official_rows as (
    select professional, services, base, commission, vales, balance, paid,
           greatest(balance - paid, 0) as pending
    from summary_rows
    union all
    select paid.professional, 0, 0, 0, 0, 0, paid.paid, 0
    from paid_by_barber paid
    where not exists (
            select 1 from summary_keys summary
            where summary.row_key = 'id:' || paid.barber_id::text)
      and not exists (
            select 1
            from official_payments payment
            join summary_keys summary
              on summary.row_key like 'name:%'
             and pg_catalog.lower(pg_catalog.btrim(payment.barber_name))
                 = pg_catalog.lower(pg_catalog.btrim(summary.professional))
            where payment.barber_id = paid.barber_id
              and payment.status = 'paid')
  ),
  official_by_name as (
    select professional, sum(services) as services, sum(base) as base,
           sum(commission) as commission, sum(vales) as vales,
           sum(balance) as balance, sum(paid) as paid, sum(pending) as pending
    from official_rows
    group by professional
  ),
  snapshot_rows as (
    select item ->> 'professional' as professional,
           (item ->> 'services')::numeric as services,
           pg_catalog.round((item ->> 'base')::numeric, 2) as base,
           pg_catalog.round((item ->> 'commission')::numeric, 2) as commission,
           pg_catalog.round((item ->> 'vales')::numeric, 2) as vales,
           pg_catalog.round((item ->> 'balance')::numeric, 2) as balance,
           pg_catalog.round((item ->> 'paid')::numeric, 2) as paid,
           pg_catalog.round((item ->> 'pending')::numeric, 2) as pending
    from pg_catalog.jsonb_array_elements(p_totals -> 'rows') item
  ),
  snapshot_by_name as (
    select professional, sum(services) as services, sum(base) as base,
           sum(commission) as commission, sum(vales) as vales,
           sum(balance) as balance, sum(paid) as paid, sum(pending) as pending
    from snapshot_rows
    group by professional
  ),
  snapshot_totals as (
    select (p_totals #>> '{totals,services}')::numeric as services,
           pg_catalog.round((p_totals #>> '{totals,base}')::numeric, 2) as base,
           pg_catalog.round((p_totals #>> '{totals,commission}')::numeric, 2) as commission,
           pg_catalog.round((p_totals #>> '{totals,vales}')::numeric, 2) as vales,
           pg_catalog.round((p_totals #>> '{totals,balance}')::numeric, 2) as balance,
           pg_catalog.round((p_totals #>> '{totals,paid}')::numeric, 2) as paid,
           pg_catalog.round((p_totals #>> '{totals,pending}')::numeric, 2) as pending
  ),
  snapshot_payments as (
    select item ->> 'barberName' as barber_name,
           pg_catalog.round((item ->> 'amountPaid')::numeric, 2) as amount_paid,
           item ->> 'paymentMethod' as payment_method,
           (item ->> 'paidAt')::timestamptz as paid_at,
           item ->> 'status' as status,
           item ->> 'note' as note,
           count(*) as occurrences
    from pg_catalog.jsonb_array_elements(p_totals -> 'paymentsHistory') item
    group by 1, 2, 3, 4, 5, 6
  ),
  official_payment_history as (
    select payment.barber_name, payment.amount_paid,
           case payment.payment_method
             when 'pix' then 'Pix'
             when 'cash' then 'Dinheiro'
             when 'bank_transfer' then 'Transferência'
             when 'card' then 'Cartão'
             else 'Outro'
           end as payment_method,
           payment.paid_at, payment.status, payment.note,
           count(*) as occurrences
    from official_payments payment
    group by 1, 2, 3, 4, 5, 6
  ),
  snapshot_vales as (
    select item ->> 'barberName' as barber_name,
           pg_catalog.round((item ->> 'value')::numeric, 2) as amount,
           item ->> 'description' as description,
           (item ->> 'timestamp')::bigint as occurred_ms,
           count(*) as occurrences
    from pg_catalog.jsonb_array_elements(p_totals -> 'valesHistory') item
    group by 1, 2, 3, 4
  ),
  official_vale_history as (
    select advance.barber_name, advance.amount, advance.description,
           pg_catalog.floor(
             extract(epoch from advance.occurred_at) * 1000)::bigint
             as occurred_ms,
           count(*) as occurrences
    from official_advances advance
    group by 1, 2, 3, 4
  )
  select
    -- Coerência interna de cada linha e dos totais com as linhas.
    not exists (
      select 1 from snapshot_rows row
      where row.balance <> row.commission - row.vales
         or row.pending <> greatest(row.balance - row.paid, 0))
    and (select totals.services = coalesce(sum(row.services), 0)
              and totals.base = coalesce(sum(row.base), 0)
              and totals.commission = coalesce(sum(row.commission), 0)
              and totals.vales = coalesce(sum(row.vales), 0)
              and totals.balance = coalesce(sum(row.balance), 0)
              and totals.paid = coalesce(sum(row.paid), 0)
              and totals.pending = coalesce(sum(row.pending), 0)
         from snapshot_totals totals
         left join snapshot_rows row on true
         group by totals.services, totals.base, totals.commission,
                  totals.vales, totals.balance, totals.paid, totals.pending)
    -- Mesma quantidade de linhas e mesmos valores por profissional.
    and (select count(*) from snapshot_rows)
        = (select count(*) from official_rows)
    and not exists (
      select 1
      from snapshot_by_name snapshot
      full join official_by_name official
        on official.professional = snapshot.professional
      where official.professional is null
         or snapshot.professional is null
         or snapshot.services <> official.services
         or snapshot.base <> official.base
         or snapshot.commission <> official.commission
         or snapshot.vales <> official.vales
         or snapshot.balance <> official.balance
         or snapshot.paid <> official.paid
         or snapshot.pending <> official.pending)
    -- Totais contra os registros oficiais, incluindo atendimentos,
    -- base e pendente, que a validação anterior não conferia. O pago
    -- oficial soma os pagamentos ativos, não as linhas, para uma
    -- atribuição duplicada ou parcial às linhas também recusar.
    and (select totals.services
              = (select coalesce(sum(row.services), 0) from official_rows row)
              and totals.base
              = (select coalesce(sum(row.base), 0) from official_rows row)
              and totals.commission
              = (select coalesce(sum(row.commission), 0) from official_rows row)
              and totals.vales
              = (select coalesce(sum(row.vales), 0) from official_rows row)
              and totals.balance
              = (select coalesce(sum(row.balance), 0) from official_rows row)
              and totals.paid
              = (select coalesce(sum(payment.amount_paid), 0)
                 from official_payments payment where payment.status = 'paid')
              and totals.pending
              = (select coalesce(sum(row.pending), 0) from official_rows row)
         from snapshot_totals totals)
    -- Históricos idênticos como multiconjuntos.
    and not exists (
      select 1
      from snapshot_payments snapshot
      full join official_payment_history official
        on official.barber_name = snapshot.barber_name
       and official.amount_paid = snapshot.amount_paid
       and official.payment_method = snapshot.payment_method
       and official.paid_at = snapshot.paid_at
       and official.status = snapshot.status
       and official.note is not distinct from snapshot.note
      where official.barber_name is null
         or snapshot.barber_name is null
         or snapshot.occurrences <> official.occurrences)
    and not exists (
      select 1
      from snapshot_vales snapshot
      full join official_vale_history official
        on official.barber_name = snapshot.barber_name
       and official.amount = snapshot.amount
       and official.description = snapshot.description
       and official.occurred_ms = snapshot.occurred_ms
      where official.barber_name is null
         or snapshot.barber_name is null
         or snapshot.occurrences <> official.occurrences)
  into v_matches;

  if not coalesce(v_matches, false) then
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

revoke all on function public.close_financial_month(text, jsonb)
  from public, anon;
grant execute on function public.close_financial_month(text, jsonb)
  to authenticated;

comment on function public.close_financial_month(text, jsonb) is
  'Fecha o mês do dono autenticado na própria barbearia, com autor e instante do servidor, recusando mês futuro, mês vazio, retrato malformado e retrato divergente dos registros oficiais em linhas, totais e históricos.';

-- Verificação somente leitura; todos os resultados devem ser true.
select
  has_function_privilege('authenticated', 'public.close_financial_month(text,jsonb)', 'EXECUTE')
    as close_month_executable,
  not has_function_privilege('anon', 'public.close_financial_month(text,jsonb)', 'EXECUTE')
    as anon_close_month_denied,
  not has_function_privilege('authenticated',
    'private.financial_closing_snapshot_well_formed(jsonb,text)', 'EXECUTE')
    as snapshot_shape_helper_not_executable,
  not has_table_privilege('authenticated', 'public.financial_month_closings', 'INSERT')
    as client_closing_insert_denied;

commit;
