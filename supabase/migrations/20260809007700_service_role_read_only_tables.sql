-- Credencial de servidor somente leitura nas tabelas (077).
--
-- Inventário de 2026-12-31 (docs/service-role-hardening.md): a chave
-- service_role só é lida nos apoios de servidor do agendamento público
-- e da cobrança. Nenhum endpoint escreve direto em tabela: toda
-- escrita passa por RPC security definer (criação pública e interna de
-- agendamento, cobrança, selos, convites, suporte), que roda como dono
-- da função e não depende dos grants de service_role. O acesso direto
-- restante é somente leitura (barbershops, barbers, services,
-- loyalty_cards e loyalty_programs, com projeção fixa e filtro de
-- tenant).
--
-- Mesmo assim, a baseline e os privilégios padrão concediam ALL a
-- service_role nas tabelas: com a chave vazada, INSERT/UPDATE/DELETE
-- diretos via PostgREST pulariam validações, locks, entitlement
-- comercial e isolamento entre barbearias, porque service_role ignora
-- RLS. Esta migração revoga toda concessão de escrita direta de
-- service_role em tabelas, visões e sequências dos schemas public e
-- private (inclusive concessão por coluna), revoga CREATE no schema
-- public e faz tabela/sequência nova nascer somente leitura para
-- service_role. SELECT direto e EXECUTE das RPCs do servidor ficam
-- como estão; reduzir o SELECT tabela a tabela é fase posterior, após
-- trocar as leituras diretas por RPC estreita.
--
-- Sem mudança de código: o sistema publicado já funciona só com
-- leitura direta e RPC, antes e depois desta migração, então não há
-- janela de quebra entre publicar código e aplicar a migração.
-- Rollback, se algum fluxo legítimo quebrar: migração revisada
-- separada concedendo de volta só o privilégio necessário na tabela
-- necessária, nunca fallback automático.

begin;

-- Revoga, objeto a objeto, cada concessão existente de service_role
-- que não seja SELECT em tabelas, visões, visões materializadas,
-- tabelas estrangeiras e sequências. Iterar a ACL existente evita
-- pedir privilégio inválido para o tipo do objeto (TRUNCATE em visão,
-- por exemplo) e cobre concessão feita fora das migrações.
do $$
declare
  grant_row record;
begin
  for grant_row in
    select n.nspname as schema_name,
           c.relname as object_name,
           a.privilege_type
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join lateral aclexplode(c.relacl) a
     where n.nspname in ('public', 'private')
       and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
       and a.grantee = 'service_role'::regrole::oid
       and a.privilege_type <> 'SELECT'
  loop
    execute format(
      'revoke %s on table %I.%I from service_role',
      grant_row.privilege_type,
      grant_row.schema_name,
      grant_row.object_name
    );
  end loop;

  -- Concessão por coluna não sai com a revogação da tabela.
  for grant_row in
    select n.nspname as schema_name,
           c.relname as object_name,
           att.attname as column_name,
           a.privilege_type
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute att on att.attrelid = c.oid
      cross join lateral aclexplode(att.attacl) a
     where n.nspname in ('public', 'private')
       and c.relkind in ('r', 'p', 'v', 'f')
       and a.grantee = 'service_role'::regrole::oid
       and a.privilege_type <> 'SELECT'
  loop
    execute format(
      'revoke %s (%I) on table %I.%I from service_role',
      grant_row.privilege_type,
      grant_row.column_name,
      grant_row.schema_name,
      grant_row.object_name
    );
  end loop;
end
$$;

-- Sequência também perde o SELECT: leitura de sequência (currval) não
-- é usada por nenhum endpoint e USAGE/UPDATE permitiriam avançar ou
-- reiniciar contadores com a chave vazada.
revoke all on all sequences in schema public from service_role;
revoke all on all sequences in schema private from service_role;

-- A credencial de servidor não cria objeto no schema public.
revoke create on schema public from service_role;

-- Objeto novo criado pela role das migrações nasce somente leitura
-- para service_role (a migração 060 já fazia isso para anon,
-- authenticated e PUBLIC). Migração futura que precise de escrita
-- direta do servidor concede explicitamente, com revisão.
alter default privileges for role postgres in schema public
  revoke insert, update, delete, truncate, references, trigger
  on tables from service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from service_role;
alter default privileges for role postgres in schema private
  revoke insert, update, delete, truncate, references, trigger
  on tables from service_role;
alter default privileges for role postgres in schema private
  revoke all on sequences from service_role;

commit;
