-- 060: privilégios padrão restritos para objetos novos no schema public.
--
-- Até aqui, tabela, sequência ou função nova criada no schema public
-- nascia com concessão ampla para anon e authenticated (e função com
-- EXECUTE para PUBLIC, que anon/authenticated herdam). Cada migração
-- precisava lembrar de revogar; esquecer uma vez expunha o objeto novo
-- pela API antes de qualquer política ou concessão pensada.
--
-- A partir desta migração, objeto novo criado pela role das migrações
-- (postgres) no schema public nasce sem concessão para anon,
-- authenticated e PUBLIC. Migração futura concede explicitamente só o
-- necessário, como as migrações atuais já fazem objeto a objeto.
-- Objetos existentes não são alterados e o funcionamento atual não
-- muda: service_role mantém a concessão padrão do servidor e continua
-- recebendo EXECUTE nas funções novas, como hoje.
--
-- O EXECUTE público de função nova só sai revogando o padrão global da
-- role (sem schema): revogar só no schema public não remove a
-- concessão pública embutida do PostgreSQL. Isso vale para função nova
-- criada por postgres em qualquer schema, o que combina com a regra
-- atual de conceder EXECUTE explicitamente em toda função nova.
--
-- Limite conhecido: os padrões da role supabase_admin não podem ser
-- alterados por esta migração (permissão negada para postgres). As
-- migrações do projeto rodam como postgres, então o caminho normal de
-- criação fica coberto; objeto criado manualmente por outra role
-- continua exigindo revogação explícita na própria migração.

begin;

alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;

commit;
