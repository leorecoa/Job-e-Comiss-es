# Supabase local e integração de staging

As migrations em `supabase/migrations/` são a fonte canônica para criar um
banco local vazio. A baseline estrutural reproduz o schema da aplicação
observado em produção; ela não altera projetos existentes nem inclui dados.

## Pré-requisitos

- Node.js 22 compatível com o projeto.
- Docker Desktop iniciado e saudável (só para a stack local).
- Dependências instaladas com `npm install` (a CLI do Supabase já é
  devDependency do projeto).

## Comandos locais

Execute a partir da raiz do repositório:

```bash
npx supabase --version
npx supabase start
npx supabase db reset
npx supabase status
npx supabase stop
```

A configuração local versionada fica em `supabase/config.toml`. As
migrations são aplicadas em ordem numérica (sequência completa em
`supabase/migrations/`, hoje 001–080 aplicadas em produção (001–079 em 2026-12-31 e 080 em 2027-01-02, com backup antes); não reaplicar em produção). A migração 081 (validação completa do retrato do fechamento mensal) está preparada no repositório e ainda não aplicada em produção; o banco descartável local e a CI aplicam a sequência completa, incluindo ela.

O `supabase/seed.sql` é exclusivamente local/staging e cria dois tenants
fictícios, cada um com um barbeiro e um serviço ativos. Ele não cria
usuários Auth, appointments, e-mails ou dados reais. Nunca aplique o seed
em produção.

Execute os testes pgTAP locais depois do reset:

```bash
npm run test:db -- --local
# equivalente: npx supabase test db --local supabase/tests
```

Os testes criam usuários Auth e profiles fictícios somente dentro de
transações revertidas. Eles simulam JWTs locais para comprovar isolamento
de owners e barbers, constraints tenant-scoped e o contrato das RPCs
públicas.

O dump estrutural remoto é somente uma fonte read-only para revisão. Dumps
brutos ficam fora do repositório e nunca incluem dados. O schema
`storage` é gerenciado pelo Supabase; a baseline versiona somente o
bucket e as policies da aplicação.

Use `supabase db reset --local` exclusivamente na stack local. Nunca use
`db reset --linked` ou `db reset --db-url`, e nunca execute reset em
produção. O único `db push` permitido é o do script da etapa 5, somente
para o projeto de staging dedicado (seção abaixo) — nunca para produção.

## Produção existente

A baseline cria projetos novos, mas não deve ser aplicada retroativamente
sem uma estratégia revisada de migration history. Projetos existentes
exigirão uma etapa futura de alinhamento; correções devem ser feitas por
novas migrations, nunca editando migrations já aplicadas.

O procedimento revisável para reconciliar o histórico de produção está em
`docs/supabase-production-migration-history-rollout.md`.

## Portão de banco na CI (pgTAP descartável)

A cada PR e push na `main`, o job de verificação existente da CI roda
o contrato `tests/contracts/pgtap-ci.test.ts`, que executa
`npm run test:db:descartavel` (`scripts/test-db-disposable.mjs`):

1. sobe um PostgreSQL descartável local, ouvindo só em socket, sem
   rede, sem Docker e sem tocar staging ou produção;
2. aplica o bootstrap mínimo da plataforma Supabase versionado em
   `scripts/sql/supabase-platform-bootstrap.sql` (roles
   `anon`/`authenticated`/`service_role`, schemas
   `auth`/`storage`/`extensions`, `auth.users`,
   `auth.uid()`/`role()`/`jwt()`, `storage.buckets`/`objects` e os
   privilégios padrão de objetos novos do schema `public`);
3. instala a extensão pgTAP nesse banco (na CI, se o pacote
   `postgresql-<versão>-pgtap` faltar, o script o instala via apt;
   fora da CI nada é instalado na máquina de quem roda);
4. aplica todas as migrações de `supabase/migrations/` em ordem, cada
   uma em sua transação, e o seed fictício;
5. roda cada arquivo de `supabase/tests/` e confere a saída TAP
   (plano e `ok`/`not ok`); qualquer falha reprova o PR.

Sem PostgreSQL ou sem a extensão pgTAP, o script sai com código 2:
fora da CI o contrato pula como limitação declarada do ambiente; na
CI é falha, para o portão nunca sumir em silêncio. Para rodar
manualmente é preciso PostgreSQL local com pgTAP instalado e usuário
sem privilégios (o PostgreSQL recusa root):

```bash
npm run test:db:descartavel
npm run test:db:descartavel -- --only tenant_isolation
```

Limites declarados do portão:

- O bootstrap reproduz só o que migrações e testes pressupõem da
  plataforma; ele não substitui a stack local do Supabase
  (`supabase start`) nem prova Auth/Storage reais.
- A migração 072 restaura a barbearia da validação de cobrança e para
  sem alterar nada se ela não estiver no estado esperado de produção.
  Num banco novo esse estado não existe, então o portão reproduz o
  estado mínimo esperado antes da 072 e remove a fixture logo após as
  migrações, sem editar migração já aplicada. Pelo mesmo motivo,
  `supabase db reset` num banco vazio para na 072: corrigir isso exige
  decisão própria sobre a migração, fora deste portão.
- O seed fictício cria os dois tenants como parceiras fundadoras:
  sem assinatura a escrita operacional pausa (migrações 056/058) e os
  testes de agenda/catálogo sobre o seed não exercitariam o caminho
  liberado.

## Integração opcional de staging no CI (etapa 5)

O workflow `.github/workflows/supabase-integration.yml` roda em PRs para a
`main` e manualmente (`workflow_dispatch`). Ele é **opcional**: sem a
variável de staging configurada, o job aparece como **skipped** e o PR não
falha. O CI normal (`ci.yml`) não depende dele.

Quando configurado, o job executa `npm run test:db`
(`scripts/test-db.mjs`), que:

1. vincula o projeto de staging (`supabase link --project-ref <ref>`);
2. aplica as migrations **somente no staging**
   (`supabase db push --linked --include-seed` — o seed fictício e
   idempotente é necessário porque os testes pgTAP esperam os dois
   tenants fictícios);
3. roda os testes SQL de `supabase/tests/` contra o staging
   (`supabase test db --linked supabase/tests`).

Travas de segurança do script:

- Sem as três variáveis de staging, ele imprime "ignorado", sai com
  código 0 e não toca em nenhum banco.
- Se `SUPABASE_STAGING_PROJECT_REF` for igual a
  `SUPABASE_PRODUCTION_PROJECT_REF`, ele recusa e sai com erro antes de
  qualquer comando. **Nunca** aponte o staging para o projeto de produção.
- A senha do banco vai só pelo ambiente do processo, nunca pela linha de
  comando nem para o log. Nenhum segredo é impresso.
- O staging precisa ser um projeto Supabase **dedicado e descartável**,
  sem dados reais: os testes esperam exatamente os tenants fictícios do
  seed. Não reutilize um projeto com barbearias de verdade.

### Variáveis e segredos no GitHub

Configure em **Settings → Secrets and variables → Actions** do
repositório. Valores nunca vão para o chat, para o código ou para este
documento.

| Nome | Tipo | Para quê |
| --- | --- | --- |
| `SUPABASE_STAGING_PROJECT_REF` | variável | Ref do projeto de staging dedicado. Sem ela, o job é skipped (o contexto `secrets` não existe em `jobs.<id>.if`, por isso a trava usa variável). |
| `SUPABASE_PRODUCTION_PROJECT_REF` | variável (opcional, recomendada) | Ref de produção, só como trava anti-erro: se for igual à de staging, o script recusa. Nunca é destino de nada. |
| `SUPABASE_ACCESS_TOKEN` | segredo | Token de acesso da conta Supabase (Dashboard → Account → Access Tokens), usado pela CLI para vincular e aplicar migrations no staging. |
| `SUPABASE_STAGING_DB_PASSWORD` | segredo | Senha do banco **de staging** (a definida na criação do projeto de staging). |

Para rodar o mesmo fluxo manualmente na sua máquina, exporte as três
variáveis de staging no terminal e execute `npm run test:db`. Para só ver
o plano sem executar: `npm run test:db -- --dry-run`.

> Observação de permissão: a integração do GitHub usada pela automação
> pode não ter permissão para criar/editar arquivos em
> `.github/workflows/` (erro 403 já ocorreu neste repositório). Se o push
> do workflow falhar, o dono do repositório cria o arquivo manualmente
> pela interface do GitHub com o conteúdo versionado no PR/pacote da
> etapa 5; o restante da etapa (script, teste e esta documentação) não
> depende do workflow para funcionar localmente.

## Dívidas preservadas

- Dois índices equivalentes em `appointments`.
- Policies de escrita do Storage consolidadas pela migration `20260809000900`.
- View pública legada `public_appointment_slots` removida pela migration `20260809001000`.
- Privilégios de `profiles` endurecidos pela migration `20260809000800`.
- Privilégios dos helpers privados endurecidos pela migration `20260809000700`.
- Search paths dos helpers privados a revisar.
