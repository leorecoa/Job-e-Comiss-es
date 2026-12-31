-- =====================================================================
-- PROPOSTA SUBSTITUÍDA — NÃO APLICAR. NÃO É MIGRATION.
-- A fase A desta proposta virou a migração numerada
-- 20260809007700_service_role_read_only_tables.sql (escopo ampliado
-- para toda escrita direta de service_role, provado no portão pgTAP
-- da CI), aguardando backup e aprovação explícita para aplicar em
-- produção. Este arquivo fica só como registro histórico.
-- Etapa 7 (hardening service_role), 18/12/2026.
--
-- Este arquivo fica em docs/proposals/ de propósito: fora de
-- supabase/migrations/, nenhum `db push`/`db reset` o executa.
-- Ele só vira migration numerada depois de:
--   1. revisão do dono;
--   2. teste no staging dedicado (etapa 5) com os pgTAP de
--      supabase/tests/ verdes, incluindo tenant_isolation_test.sql;
--   3. confirmação de que nenhum script administrativo em uso depende
--      de INSERT direto em appointments com service_role;
--   4. OK explícito para aplicar em produção (manual, como as demais).
--
-- Contexto: a baseline (migration 003) concede `grant all on table
-- public.appointments to service_role`. Nenhum endpoint versionado usa
-- INSERT direto (auditoria em docs/service-role-hardening.md): a criação
-- pública passa pela RPC security definer create_public_appointment e a
-- interna pelas RPCs create_owner_appointment/create_barber_appointment.
-- Como service_role ignora RLS, o grant direto é um bypass administrativo
-- das validações, locks e do entitlement comercial dessas RPCs.
--
-- Fase A (esta proposta): revogar só o INSERT direto. As RPCs
-- security definer continuam inserindo normalmente (rodam como dono da
-- função, não como service_role). SELECT/UPDATE/DELETE diretos ficam
-- para uma fase posterior, após inventário de scripts de suporte.
-- =====================================================================

-- FASE A — revogar INSERT direto de service_role em appointments.
revoke insert on table public.appointments from service_role;

-- Validação somente leitura (tudo deve ser true depois da fase A):
select
  not has_table_privilege('service_role', 'public.appointments', 'INSERT')
    as service_role_insert_denied,
  not has_any_column_privilege('service_role', 'public.appointments', 'INSERT')
    as service_role_column_insert_denied,
  has_function_privilege(
    'service_role',
    'public.create_public_appointment(uuid,uuid,uuid,text,text,timestamptz,timestamptz,text)',
    'EXECUTE'
  ) as public_creation_rpc_still_executable,
  not has_table_privilege('anon', 'public.appointments', 'INSERT')
    as anon_insert_still_denied,
  not has_table_privilege('authenticated', 'public.appointments', 'INSERT')
    as authenticated_insert_still_denied;

-- =====================================================================
-- FASE B (futura, separada — NÃO executar junto com a fase A):
-- depois de inventariar scripts de suporte/diagnóstico e confirmar que
-- nenhum precisa de leitura/escrita direta, avaliar:
--
--   revoke update, delete on table public.appointments from service_role;
--   -- SELECT direto é o último a sair: pode haver diagnóstico manual.
--   -- revoke select on table public.appointments from service_role;
--
-- Rollback da fase A, se algum fluxo legítimo quebrar (migration
-- revisada separada, nunca fallback automático):
--
--   grant insert on table public.appointments to service_role;
-- =====================================================================
