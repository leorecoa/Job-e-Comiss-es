-- Fase 6 (automação e financeiro): persistência da fila de mensagens
-- assistidas, do fechamento mensal e da trilha de auditoria financeira.
--
-- Preparada, aplicação remota pendente (manual, no SQL Editor, depois das
-- migrações 046-049). Sem ela o app degrada: marcações de enviado/opt-out
-- e fechamentos ficam salvos só no aparelho (localStorage escopado por
-- barbearia) e a tela avisa isso. Nenhum envio automático é criado aqui:
-- o WhatsApp continua manual assistido via link wa.me, sem custo.
--
-- Segurança: RLS por barbershop_id em todas as tabelas. Dono gerencia tudo
-- da própria barbearia; barbeiro só lê/registra envios e opt-outs da
-- própria barbearia (para enviar os avisos da agenda dele sem repetir).
-- Fechamento mensal e auditoria são só do dono. A trilha de auditoria não
-- aceita escrita direta do cliente: só os gatilhos (security definer)
-- gravam, inclusive alterações em financial_records.

create table public.message_dispatches (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  dispatch_key text not null,
  kind text not null check (kind in ('confirmation', 'reminder', 'cancellation', 'inactive')),
  appointment_id uuid references public.appointments (id) on delete set null,
  client_phone text not null check (client_phone ~ '^[0-9]{10,11}$'),
  sent_by uuid,
  sent_at timestamptz not null default now(),
  constraint message_dispatches_tenant_key unique (barbershop_id, dispatch_key)
);

create table public.message_opt_outs (
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  client_phone text not null check (client_phone ~ '^[0-9]{10,11}$'),
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (barbershop_id, client_phone)
);

create table public.financial_month_closings (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  period_month text not null check (period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  totals jsonb not null default '{}'::jsonb,
  closed_by uuid,
  closed_at timestamptz not null default now(),
  reopened_by uuid,
  reopened_at timestamptz,
  constraint financial_month_closings_tenant_period unique (barbershop_id, period_month)
);

create table public.financial_audit_log (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index message_dispatches_barbershop_sent_idx
  on public.message_dispatches (barbershop_id, sent_at desc);
create index financial_audit_log_barbershop_created_idx
  on public.financial_audit_log (barbershop_id, created_at desc);

alter table public.message_dispatches enable row level security;
alter table public.message_opt_outs enable row level security;
alter table public.financial_month_closings enable row level security;
alter table public.financial_audit_log enable row level security;

-- Fila de mensagens: dono e barbeiro da mesma barbearia leem/registram;
-- apagar marcação (desfazer) é só do dono. O agendamento, quando informado,
-- precisa ser da mesma barbearia.
create policy message_dispatches_read_own_barbershop
  on public.message_dispatches for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() in ('owner', 'barber'));
create policy message_dispatches_insert_own_barbershop
  on public.message_dispatches for insert to authenticated
  with check (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() in ('owner', 'barber')
    and (appointment_id is null or exists (
      select 1 from public.appointments a
      where a.id = message_dispatches.appointment_id
        and a.barbershop_id = message_dispatches.barbershop_id)));
create policy message_dispatches_owner_delete_own_barbershop
  on public.message_dispatches for delete to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner');

create policy message_opt_outs_read_own_barbershop
  on public.message_opt_outs for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() in ('owner', 'barber'));
create policy message_opt_outs_insert_own_barbershop
  on public.message_opt_outs for insert to authenticated
  with check (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() in ('owner', 'barber'));
create policy message_opt_outs_owner_delete_own_barbershop
  on public.message_opt_outs for delete to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner');

-- Fechamento mensal: só o dono da barbearia lê, fecha e reabre.
create policy financial_month_closings_owner_all_own_barbershop
  on public.financial_month_closings for all to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner')
  with check (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner');

-- Auditoria: dono lê a da própria barbearia; ninguém escreve direto.
create policy financial_audit_log_owner_read_own_barbershop
  on public.financial_audit_log for select to authenticated
  using (barbershop_id = private.current_user_barbershop_id()
    and private.current_user_role() = 'owner');

revoke all on table public.message_dispatches from anon, authenticated;
revoke all on table public.message_opt_outs from anon, authenticated;
revoke all on table public.financial_month_closings from anon, authenticated;
revoke all on table public.financial_audit_log from anon, authenticated;
grant select, insert, delete on table public.message_dispatches to authenticated;
grant select, insert, delete on table public.message_opt_outs to authenticated;
grant select, insert, update, delete on table public.financial_month_closings to authenticated;
grant select on table public.financial_audit_log to authenticated;

-- Trilha de auditoria: gatilhos security definer gravam fechamento/
-- reabertura e qualquer alteração nos registros financeiros, sempre com
-- o tenant da linha alterada. O cliente não consegue forjar nem apagar.
create or replace function private.audit_financial_month_closing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  insert into public.financial_audit_log (barbershop_id, actor_id, action, entity, entity_id, details)
  values (
    new.barbershop_id,
    auth.uid(),
    case
      when tg_op = 'INSERT' then 'month_closed'
      when new.reopened_at is not null and old.reopened_at is null then 'month_reopened'
      else 'month_closing_updated'
    end,
    'financial_month_closings',
    new.id::text,
    pg_catalog.jsonb_build_object('period_month', new.period_month, 'totals', new.totals)
  );
  return new;
end;
$$;

create trigger financial_month_closings_audit
  after insert or update on public.financial_month_closings
  for each row execute function private.audit_financial_month_closing();

create or replace function private.audit_financial_record()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_row record;
begin
  v_row := case when tg_op = 'DELETE' then old else new end;
  insert into public.financial_audit_log (barbershop_id, actor_id, action, entity, entity_id, details)
  values (
    v_row.barbershop_id,
    auth.uid(),
    'financial_record_' || pg_catalog.lower(tg_op),
    'financial_records',
    v_row.id::text,
    pg_catalog.jsonb_build_object(
      'appointment_id', v_row.appointment_id,
      'barber_id', v_row.barber_id,
      'service_type', v_row.service_type,
      'service_value', v_row.service_value,
      'commission_value', v_row.commission_value,
      'completed_at', v_row.completed_at
    )
  );
  return v_row;
end;
$$;

create trigger financial_records_audit
  after insert or update or delete on public.financial_records
  for each row execute function private.audit_financial_record();

comment on table public.message_dispatches is
  'Marcações de mensagens assistidas já enviadas (wa.me manual), para não repetir aviso. Sem envio automático.';
comment on table public.message_opt_outs is
  'Telefones que pediram para não receber mensagens da barbearia (opt-out).';
comment on table public.financial_month_closings is
  'Fechamento mensal por barbearia com retrato dos totais; reabertura fica registrada.';
comment on table public.financial_audit_log is
  'Trilha de auditoria financeira gravada só por gatilhos; leitura apenas do dono da barbearia.';

-- Verificação somente leitura; todos os resultados devem ser true.
select
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.message_dispatches'::regclass) as dispatches_rls,
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.message_opt_outs'::regclass) as opt_outs_rls,
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.financial_month_closings'::regclass) as closings_rls,
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.financial_audit_log'::regclass) as audit_rls,
  not has_table_privilege('anon', 'public.financial_audit_log', 'SELECT') as anon_audit_denied,
  not has_table_privilege('authenticated', 'public.financial_audit_log', 'INSERT') as client_audit_insert_denied;
