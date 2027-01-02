-- Migração 081: validação completa do retrato do fechamento mensal.
-- Fixtures fictícias de novembro de 2026: dois profissionais com
-- atendimento e vale, um atendimento legado sem barber_id, pagamento
-- pago e estornado, vale estornado fora do histórico e pagamento sem
-- linha de comissão no mês. Cada adulteração parte do retrato válido.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

create function pg_temp.closing_id(n integer) returns uuid
language sql immutable as $$
  select ('eeee0081-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
grant execute on function pg_temp.closing_id(integer) to authenticated;

insert into public.barbershops(id, name, slug, financial_timezone)
values
  (pg_temp.closing_id(1), 'Loja Fechamento', 'loja-fechamento-081', 'America/Sao_Paulo'),
  (pg_temp.closing_id(2), 'Loja Vizinha', 'loja-vizinha-081', 'America/Sao_Paulo');
insert into public.tenant_subscriptions(barbershop_id, plan_code, status)
values (pg_temp.closing_id(1), 'founding_partner', 'active');
insert into public.barbers(id, name, barbershop_id) values
  (pg_temp.closing_id(11), 'Ana', pg_temp.closing_id(1)),
  (pg_temp.closing_id(12), 'Bruno', pg_temp.closing_id(1)),
  (pg_temp.closing_id(13), 'Caio', pg_temp.closing_id(1));
insert into public.services(id, name, barbershop_id, price, duration_minutes, commission_rate)
values (pg_temp.closing_id(21), 'Corte', pg_temp.closing_id(1), 100, 30, 50);

insert into auth.users(id, aud, role, email) values
  (pg_temp.closing_id(101), 'authenticated', 'authenticated', 'dono-081@example.test'),
  (pg_temp.closing_id(102), 'authenticated', 'authenticated', 'vizinho-081@example.test'),
  (pg_temp.closing_id(103), 'authenticated', 'authenticated', 'barbeiro-081@example.test');
insert into public.profiles(id, role, active, barbershop_id, barber_id) values
  (pg_temp.closing_id(101), 'owner', true, pg_temp.closing_id(1), null),
  (pg_temp.closing_id(102), 'owner', true, pg_temp.closing_id(2), null),
  (pg_temp.closing_id(103), 'barber', true, pg_temp.closing_id(1), pg_temp.closing_id(11))
on conflict (id) do update set role = excluded.role, active = excluded.active,
  barbershop_id = excluded.barbershop_id, barber_id = excluded.barber_id;

insert into public.appointments(
  id, barbershop_id, barber_id, barber_name, service_id, service_type,
  service_value, commission_rate, client_name, client_phone,
  start_at, end_at, status)
values
  (pg_temp.closing_id(31), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   pg_temp.closing_id(21), 'Corte', 100, 50, 'Cliente Um', '81999999999',
   '2026-11-10T15:00:00Z', '2026-11-10T15:30:00Z', 'completed'),
  (pg_temp.closing_id(32), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   pg_temp.closing_id(21), 'Corte', 50, 50, 'Cliente Dois', '81999999999',
   '2026-11-11T15:00:00Z', '2026-11-11T15:30:00Z', 'completed'),
  (pg_temp.closing_id(33), pg_temp.closing_id(1), pg_temp.closing_id(12), 'Bruno',
   pg_temp.closing_id(21), 'Corte', 80, 40, 'Cliente Três', '81999999999',
   '2026-11-12T15:00:00Z', '2026-11-12T15:30:00Z', 'completed'),
  (pg_temp.closing_id(34), pg_temp.closing_id(1), pg_temp.closing_id(13), 'Legado',
   pg_temp.closing_id(21), 'Corte', 40, 50, 'Cliente Quatro', '81999999999',
   '2026-11-13T15:00:00Z', '2026-11-13T15:30:00Z', 'completed');

insert into public.financial_records(
  appointment_id, barbershop_id, barber_id, service_id, service_type,
  service_value, commission_rate, commission_value, completed_at)
values
  (pg_temp.closing_id(31), pg_temp.closing_id(1), pg_temp.closing_id(11),
   pg_temp.closing_id(21), 'Corte', 100, 50, 50, '2026-11-10T15:30:00Z'),
  (pg_temp.closing_id(32), pg_temp.closing_id(1), pg_temp.closing_id(11),
   pg_temp.closing_id(21), 'Corte', 50, 50, 25, '2026-11-11T15:30:00Z'),
  (pg_temp.closing_id(33), pg_temp.closing_id(1), pg_temp.closing_id(12),
   pg_temp.closing_id(21), 'Corte', 80, 40, 32, '2026-11-12T15:30:00Z'),
  (pg_temp.closing_id(34), pg_temp.closing_id(1), null,
   pg_temp.closing_id(21), 'Corte', 40, 50, 20, '2026-11-13T15:30:00Z');

insert into public.barber_advances(
  id, barbershop_id, barber_id, barber_name, amount, description,
  occurred_at, status, idempotency_key, created_by, reversed_by, reversed_at)
values
  (pg_temp.closing_id(41), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   10, 'Adiantamento', '2026-11-05T15:00:00Z', 'active',
   'vale-ativo-ana-081', pg_temp.closing_id(101), null, null),
  (pg_temp.closing_id(42), pg_temp.closing_id(1), pg_temp.closing_id(12), 'Bruno',
   5, 'Vale transporte', '2026-11-06T15:00:00Z', 'active',
   'vale-ativo-bruno-081', pg_temp.closing_id(101), null, null),
  (pg_temp.closing_id(43), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   99, 'Vale estornado', '2026-11-07T15:00:00Z', 'reversed',
   'vale-estornado-ana-081', pg_temp.closing_id(101),
   pg_temp.closing_id(101), '2026-11-08T15:00:00Z');

insert into public.commission_payments(
  id, barbershop_id, barber_id, barber_name, period_month,
  commission_amount, advances_amount, balance_amount, amount_paid,
  payment_method, paid_at, note, status, idempotency_key, created_by,
  reversed_by, reversed_at)
values
  (pg_temp.closing_id(51), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   '2026-11', 75, 10, 65, 30, 'pix', '2026-11-20T15:00:00Z',
   'primeira parte', 'paid', 'pagamento-ana-081', pg_temp.closing_id(101),
   null, null),
  (pg_temp.closing_id(52), pg_temp.closing_id(1), pg_temp.closing_id(11), 'Ana',
   '2026-11', 75, 10, 65, 10, 'cash', '2026-11-21T15:00:00Z',
   null, 'reversed', 'pagamento-estornado-081', pg_temp.closing_id(101),
   pg_temp.closing_id(101), '2026-11-22T15:00:00Z'),
  (pg_temp.closing_id(53), pg_temp.closing_id(1), pg_temp.closing_id(13), 'Caio',
   '2026-11', 12, 0, 12, 12, 'card', '2026-11-22T15:00:00Z',
   null, 'paid', 'pagamento-caio-081', pg_temp.closing_id(101),
   null, null);

create function pg_temp.valid_snapshot() returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'periodMonth', '2026-11',
    'rows', jsonb_build_array(
      jsonb_build_object('professional', 'Ana', 'services', 2, 'base', 150,
        'commission', 75, 'vales', 10, 'balance', 65, 'paid', 30, 'pending', 35),
      jsonb_build_object('professional', 'Bruno', 'services', 1, 'base', 80,
        'commission', 32, 'vales', 5, 'balance', 27, 'paid', 0, 'pending', 27),
      jsonb_build_object('professional', 'Legado', 'services', 1, 'base', 40,
        'commission', 20, 'vales', 0, 'balance', 20, 'paid', 0, 'pending', 20),
      jsonb_build_object('professional', 'Caio', 'services', 0, 'base', 0,
        'commission', 0, 'vales', 0, 'balance', 0, 'paid', 12, 'pending', 0)),
    'totals', jsonb_build_object('services', 4, 'base', 270, 'commission', 127,
      'vales', 15, 'balance', 112, 'paid', 42, 'pending', 82),
    'paymentsHistory', jsonb_build_array(
      jsonb_build_object('barberName', 'Ana', 'amountPaid', 30,
        'paymentMethod', 'Pix', 'paidAt', '2026-11-20T15:00:00+00:00',
        'status', 'paid', 'note', 'primeira parte'),
      jsonb_build_object('barberName', 'Ana', 'amountPaid', 10,
        'paymentMethod', 'Dinheiro', 'paidAt', '2026-11-21T15:00:00+00:00',
        'status', 'reversed', 'note', null),
      jsonb_build_object('barberName', 'Caio', 'amountPaid', 12,
        'paymentMethod', 'Cartão', 'paidAt', '2026-11-22T15:00:00+00:00',
        'status', 'paid', 'note', null)),
    'valesHistory', jsonb_build_array(
      jsonb_build_object('barberName', 'Ana', 'value', 10,
        'description', 'Adiantamento',
        'timestamp', floor(extract(epoch from '2026-11-05T15:00:00Z'::timestamptz) * 1000)::bigint),
      jsonb_build_object('barberName', 'Bruno', 'value', 5,
        'description', 'Vale transporte',
        'timestamp', floor(extract(epoch from '2026-11-06T15:00:00Z'::timestamptz) * 1000)::bigint)))
$$;
grant execute on function pg_temp.valid_snapshot() to authenticated;

select set_config('request.jwt.claim.sub', pg_temp.closing_id(103)::text, true);
set local role authenticated;
select throws_ok(
  $$select * from public.close_financial_month('2026-11', pg_temp.valid_snapshot())$$,
  'P0001', 'FINANCIAL_CLOSING_FORBIDDEN', 'barbeiro nao fecha o mes');

select set_config('request.jwt.claim.sub', pg_temp.closing_id(102)::text, true);
select throws_ok(
  $$select * from public.close_financial_month('2026-11', pg_temp.valid_snapshot())$$,
  'P0001', 'FINANCIAL_CLOSING_EMPTY_MONTH',
  'retrato de outra barbearia nao fecha mes vazio do vizinho');

select set_config('request.jwt.claim.sub', pg_temp.closing_id(101)::text, true);

-- Forma inválida: código próprio, sem erro de conversão.
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      pg_temp.valid_snapshot() || '{"extra": 1}'::jsonb)$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'campo desconhecido recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{periodMonth}', '"2026-10"'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'periodo do retrato divergente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,commission}', '"127"'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'numero como texto recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,base}', '270.004'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'valor fora do centavo recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      pg_temp.valid_snapshot() #- '{rows,0,pending}')$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'campo de linha faltante recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{paymentsHistory,0,paymentMethod}', '"pix"'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'forma de pagamento fora do rotulo recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{paymentsHistory,0,paidAt}',
        '"2026-02-30T15:00:00+00:00"'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'instante de pagamento invalido recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{valesHistory,0,timestamp}', '1.5'))$$,
  'P0001', 'FINANCIAL_CLOSING_INVALID_SNAPSHOT', 'instante de vale fracionado recusado');

-- Divergência de valor: mesmo código de retrato desatualizado.
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,services}', '5'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'total de atendimentos divergente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,base}', '271'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'total de base divergente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,pending}', '81'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'total pendente divergente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
        pg_temp.valid_snapshot(),
        '{rows,0,commission}', '40'), '{rows,0,balance}', '30'),
        '{rows,0,pending}', '0'), '{rows,1,commission}', '42'),
        '{rows,1,balance}', '37'), '{rows,1,pending}', '37'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS',
  'redistribuicao entre linhas preservando totais recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{rows,1,professional}', '"Outro"'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'profissional da linha divergente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(jsonb_set(pg_temp.valid_snapshot(),
        '{rows}', (pg_temp.valid_snapshot() -> 'rows')
          || (pg_temp.valid_snapshot() #> '{rows,3}')),
        '{totals,paid}', '54'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'linha duplicada recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(jsonb_set(pg_temp.valid_snapshot(),
        '{rows,0,pending}', '34'), '{totals,pending}', '81'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'pendente de linha incoerente recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{paymentsHistory,0,amountPaid}', '31'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'valor do historico de pagamento recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{paymentsHistory,0,note}', '"outra"'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'observacao do historico de pagamento recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{paymentsHistory,1,status}', '"paid"'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'situacao do historico de pagamento recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{valesHistory,0,value}', '11'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'valor do historico de vale recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{valesHistory,0,description}', '"Outro"'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'descricao do historico de vale recusada');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{valesHistory,0,timestamp}',
        to_jsonb((pg_temp.valid_snapshot() #>> '{valesHistory,0,timestamp}')::bigint + 1000)))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'instante do historico de vale recusado');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{valesHistory}',
        (pg_temp.valid_snapshot() -> 'valesHistory') || jsonb_build_array(
          jsonb_build_object('barberName', 'Ana', 'value', 99,
            'description', 'Vale estornado',
            'timestamp', floor(extract(epoch from '2026-11-07T15:00:00Z'::timestamptz) * 1000)::bigint))))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS', 'vale estornado no historico recusado');

-- Retrato atual fecha, grava como enviado e repetir não reescreve.
select lives_ok(
  $$select * from public.close_financial_month('2026-11', pg_temp.valid_snapshot())$$,
  'retrato completo e atual fecha o mes');
reset role;
select is(
  (select totals from public.financial_month_closings
   where barbershop_id = pg_temp.closing_id(1) and period_month = '2026-11'),
  pg_temp.valid_snapshot(), 'retrato gravado e o retrato conferido');
select is(
  (select closed_by from public.financial_month_closings
   where barbershop_id = pg_temp.closing_id(1) and period_month = '2026-11'),
  pg_temp.closing_id(101), 'autor do fechamento vem da sessao');

select set_config('request.jwt.claim.sub', pg_temp.closing_id(101)::text, true);
set local role authenticated;
select is(
  (select totals from public.close_financial_month('2026-11', pg_temp.valid_snapshot())),
  pg_temp.valid_snapshot(), 'fechar de novo devolve o retrato gravado');
select lives_ok(
  $$select * from public.reopen_financial_month('2026-11')$$,
  'reabertura registrada continua funcionando');
select throws_ok(
  $$select * from public.close_financial_month('2026-11',
      jsonb_set(pg_temp.valid_snapshot(), '{totals,base}', '271'))$$,
  'P0001', 'FINANCIAL_CLOSING_STALE_TOTALS',
  'depois de reabrir, retrato divergente volta a ser recusado');
select lives_ok(
  $$select * from public.close_financial_month('2026-11', pg_temp.valid_snapshot())$$,
  'depois de reabrir, retrato atual fecha de novo');
reset role;

select ok(not has_function_privilege('anon',
  'public.close_financial_month(text,jsonb)', 'EXECUTE'),
  'anon nao executa o fechamento');
select ok(not has_function_privilege('authenticated',
  'private.financial_closing_snapshot_well_formed(jsonb,text)', 'EXECUTE'),
  'cliente nao executa a funcao auxiliar de forma');

select * from finish();
rollback;
