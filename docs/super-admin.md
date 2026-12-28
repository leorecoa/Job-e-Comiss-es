# Super Admin global (fase 3)

Painel administrativo do dono do SaaS: visão de todas as barbearias,
assinaturas, MRR contratado, eventos de pagamento e auditoria — somente leitura
nesta fase. Rota `/admin`, endpoints `GET /api/admin/overview` e
`GET /api/admin/session`, migração
`supabase/migrations/20260809004700_platform_super_admin.sql`
(**aplicada em produção em 2026-12-18** — sem ela, em um ambiente novo,
o painel responde indisponível e o restante do app não muda).

## Modelo de permissão

Os papéis existentes (`owner`/`barber` em `profiles`) são sempre presos
a uma barbearia e não servem para o dono da plataforma. A fase 3 cria a
tabela separada `platform_admins` (por `user_id` do Supabase Auth):

- Ninguém vira super admin por cadastro, convite, tela ou frontend —
  a concessão é manual, no SQL Editor do Supabase (passo abaixo).
- A decisão é do banco: as RPCs `platform_admin_check` e
  `platform_admin_overview` são `security definer`, executáveis só por
  `service_role` (servidor Vercel). O navegador nunca recebe a chave
  `service_role` nem lê as tabelas novas (RLS ligada, sem políticas e
  sem CRUD direto, mesmo padrão das tabelas comerciais).
- O endpoint valida a sessão Supabase no servidor e passa só o user id
  validado; nenhum id de barbearia/usuário é aceito da requisição.
  Sem sessão: `401`. Dono/barbeiro comum: `403`, sem dado nenhum.
  Sem a migração 047: `503 ADMIN_UNAVAILABLE` (degrada sem quebrar).
- RLS e isolamento das tabelas existentes não mudam.

## O que o painel mostra

- Indicadores globais: estabelecimentos (total/ativos), usuários
  (donos/barbeiros, ativos), barbeiros ativos, clientes atendidos
  (telefones distintos por barbearia, somados), assinaturas por estado
  efetivo (ativas, teste, pendentes, inadimplentes em tolerância,
  bloqueadas, canceladas, sem assinatura/grandfather).
- **MRR contratado**: soma do preço mensal atual dos planos em estado
  efetivo `active`. É valor contratado, não receita recebida nem lucro:
  taxas, reembolsos e despesas ainda não são medidos neste painel.
  Tolerância (`past_due`/`blocked`) aparece como MRR em risco e teste
  grátis como potencial — nenhum dos dois entra no MRR.
- Histórico de novas assinaturas (mais recentes), cancelamentos com
  retenção de dados (30 dias) e taxas de cancelamento/retenção sobre o
  estado atual das assinaturas (uma linha por barbearia; não é churn
  mensal, pois ainda não há livro histórico de assinaturas).
- Planos contratados e limites por plano (preço, máximo de barbeiros,
  dias de teste, assinaturas e MRR por plano).
- Busca por estabelecimento, slug, dono, e-mail, plano ou id (filtra a
  lista; os indicadores continuam globais).
- Consulta de pagamentos: eventos já registrados pelo webhook do Asaas
  (`billing_webhook_events`, sem payload bruto) e, por barbearia,
  forma de pagamento e próxima cobrança. Valores de cobranças
  individuais continuam no Asaas/histórico do dono — nada é inventado.
- Histórico de atividades administrativas (auditoria) e legenda visual
  explicando indicadores, estados e ações da tela.

## Auditoria

Toda leitura do painel — e toda tentativa negada — grava uma linha em
`platform_admin_audit_log` (quem, e-mail, ação, quando). A busca é
registrada só pelo tamanho do termo, nunca pelo termo (pode conter
e-mail de cliente). A trilha aparece no próprio painel.

## Passo a passo para o Leandro ativar

> Nunca cole chave ou token no chat, no GitHub ou em print. Este passo
> não usa chave nenhuma: é só SQL no painel do Supabase.

1. As migrações 046 (`20260809004600_billing_webhook_robustness.sql`) e
   047 (`20260809004700_platform_super_admin.sql`) já estão aplicadas em
   produção (2026-12-18); não as reaplique. Em um ambiente novo, aplique
   as migrações na ordem, no **SQL Editor** do Supabase, conferindo que
   a última consulta de cada arquivo retorna só `true`.
2. Torne-se super admin com o e-mail da sua conta do app (troque pelo
   seu e-mail de login; rode uma vez):

   ```sql
   insert into public.platform_admins (user_id, note)
   select id, 'dono do SaaS'
   from auth.users
   where lower(email) = lower('SEU-EMAIL-DE-LOGIN')
   on conflict (user_id) do nothing;

   select a.user_id, u.email
   from public.platform_admins a
   join auth.users u on u.id = a.user_id;
   ```

   A segunda consulta precisa listar o seu e-mail. Se vier vazia, o
   e-mail não é o da conta cadastrada no app — confira e rode de novo.
3. Entre no app com essa conta e abra `/admin` (o atalho
   "Administração" também aparece no menu do dono). Confira os números
   com as barbearias que você conhece.
4. Para remover um super admin um dia:
   `delete from public.platform_admins where user_id = '<id>';`
   (a auditoria dele permanece).

## Limites conhecidos / próximos passos

- Somente leitura neste painel. Desbloquear, reenviar convite e
  observações internas são a área de suporte da fase 4 (`/suporte`,
  papel `support` separado em `platform_admins`, sem acesso a este
  painel financeiro), sempre auditados — ver
  [suporte.md](suporte.md).
- A lista de barbearias é paginada no servidor (20 por página, busca
  aplicada antes da paginação); indicadores e contagens continuam
  globais. A leitura interna do banco segue limitada a 5.000 barbearias.
- Taxas de cancelamento/retenção usam o estado atual; churn mensal de
  verdade pede um livro histórico de assinaturas (fase futura).

## Receita das assinaturas (livro de cobranças)

Com a migração 054 aplicada em produção em 2026-12-21, o painel mostra, separados do MRR contratado: recebido líquido informado pelo provedor (com o bruto ao lado), confirmado aguardando liberação, pendente e vencido, taxas e estornos/chargebacks. Lucro efetivo não é calculado enquanto as despesas da plataforma não forem registradas.
