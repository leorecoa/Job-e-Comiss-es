# Módulo de suporte (fase 4)

Área de atendimento da equipe da plataforma, rota `/suporte`, endpoints
`GET /api/support/session`, `GET /api/support/overview`,
`GET /api/support/barbershop` e `POST /api/support/action`, migração
`supabase/migrations/20260809004800_platform_support.sql`
(**aplicada em produção em 2026-12-18** — sem ela, em um ambiente novo,
a área responde indisponível e o restante do app não muda).

## Papéis, claramente distintos

| Papel | Onde vive | O que pode |
|---|---|---|
| **Super Admin** | `platform_admins.role = 'super_admin'` | Painel global `/admin` (barbearias, assinaturas, MRR, pagamentos) e também a área de suporte. |
| **Suporte** | `platform_admins.role = 'support'` | Só a área de suporte, com as permissões limitadas abaixo. Não entra no `/admin`. |
| **Proprietário** | `profiles.role = 'owner'` | Só a própria barbearia, no painel normal. Nenhum acesso a `/admin` ou `/suporte` (403). |
| **Barbeiro** | `profiles.role = 'barber'` | Só a própria agenda. Nenhum acesso a `/admin` ou `/suporte` (403). |

Ninguém vira Super Admin ou Suporte por cadastro, convite, tela ou
frontend: a concessão é manual, no SQL Editor do Supabase (passo
abaixo), e não existe endpoint para conceder ou revogar privilégio.

## O que o suporte pode

- Consultar barbearias e usuários (nome, e-mail de login, papel,
  ativo/inativo, último acesso, e-mail confirmado ou não).
- Ver a **situação** da assinatura: estado efetivo (teste, ativa,
  tolerância, bloqueada, cancelada), plano e datas. Sem preço, sem
  forma de pagamento, sem MRR e sem eventos de pagamento.
- Identificar problemas de acesso: o detalhe da barbearia traz um
  diagnóstico (barbearia/usuário/barbeiro inativo, e-mail não
  confirmado, barbeiro sem vínculo, convite expirado, assinatura
  bloqueada etc.) dizendo o que o suporte pode corrigir e o que é só
  orientar o cliente.
- Histórico de atendimento: observações internas por barbearia
  (autor, papel e data; nunca aparecem para o cliente).
- Reenviar convite de equipe pendente/expirado: gera token novo de
  48 horas, revoga o anterior e mostra o link uma única vez para
  compartilhar manualmente (o envio por e-mail é a fase 5). Convite
  já aceito não é reenviado.
- Desbloqueios operacionais autorizados, com motivo obrigatório e
  confirmação na tela: reativar barbearia, perfil ou barbeiro
  inativo. Reativar barbeiro respeita o limite do plano contratado.
- Histórico de ações: toda leitura e ação de suporte, com quem fez,
  quando e em qual barbearia.

## Restrições duras (por construção)

- **Sem acesso irrestrito ao banco**: só as RPCs
  `platform_support_*`, executáveis apenas por `service_role`
  (servidor). O navegador nunca recebe essa chave; as tabelas novas
  têm RLS ligada, sem políticas e sem CRUD direto. A RLS e o
  isolamento das tabelas existentes não mudam — perfil/barbeiro de
  outra barbearia é "não encontrado" para o desbloqueio.
- **Sem alterações financeiras**: não existe ação de cobrar,
  reembolsar, trocar plano ou mexer em status/datas da assinatura.
  Bloqueio por inadimplência se resolve pelo pagamento do
  proprietário, nunca pelo suporte.
- **Sem exclusão de dados de clientes**: nenhuma ação apaga
  barbearia, usuário, agendamento ou qualquer dado. A lista de ações
  do endpoint é fechada (`add_note`, `resend_invitation`, `unblock`);
  qualquer outra é recusada com 400 antes de tocar o banco.
- **Sem alterar privilégios**: suporte não concede nem revoga Super
  Admin/Suporte, e nem o Super Admin faz isso pela tela — só SQL
  manual.
- **Tudo auditado**: leitura, busca (só o tamanho do termo), detalhe,
  observação (sem o texto na trilha), reenvio (sem token/e-mail na
  trilha), desbloqueio (com o motivo) e também tentativa negada e
  ação rejeitada gravam em `platform_admin_audit_log`.
- A visão de suporte não traz dados de clientes da barbearia
  (agendamentos, telefones): atendimento não precisa disso.

## Segurança dos endpoints

Sessão Supabase validada no servidor; o user id validado é a única
identidade (nenhum id de usuário é aceito da requisição). Quem decide
o papel é o banco, a cada chamada. Sem sessão: `401`. Proprietário ou
barbeiro comum: `403`, sem dado nenhum. Barbearia inexistente: `404`.
Ação fora da lista, sem confirmação ou sem motivo: `400`. Conflito
(convite já aceito, já ativo, limite do plano): `409` com o motivo.
Sem a migração 048: `503 SUPPORT_UNAVAILABLE` e o atalho "Suporte"
não aparece no menu.

## Passo a passo para o Leandro ativar

> Nunca cole chave ou token no chat, no GitHub ou em print. Este passo
> não usa chave nenhuma: é só SQL no painel do Supabase.

1. As migrações 046, 047 (Super Admin) e 048
   (`20260809004800_platform_support.sql`) já estão aplicadas em
   produção (2026-12-18); não as reaplique. Em um ambiente novo, aplique
   as migrações na ordem, no **SQL Editor** do Supabase, conferindo que
   a última consulta de cada arquivo retorna só `true`.
2. Garanta que você é Super Admin (passo do
   [super-admin.md](super-admin.md)); quem já estava em
   `platform_admins` continua Super Admin automaticamente.
3. Para liberar uma pessoa do suporte, ela primeiro cria a conta
   normal no app (login com e-mail e senha). Depois, rode uma vez
   trocando pelo e-mail de login dela:

   ```sql
   insert into public.platform_admins (user_id, role, note)
   select id, 'support', 'equipe de suporte'
   from auth.users
   where lower(email) = lower('EMAIL-DE-LOGIN-DA-PESSOA')
   on conflict (user_id) do update set role = 'support';

   select a.role, u.email
   from public.platform_admins a
   join auth.users u on u.id = a.user_id
   order by a.role, u.email;
   ```

   A segunda consulta precisa listar a pessoa com papel `support` e
   você com `super_admin`. Se vier vazia para ela, o e-mail não é o
   da conta cadastrada no app.
4. A pessoa entra no app e abre `/suporte` (o atalho "Suporte" também
   aparece no menu). Confira buscando uma barbearia conhecida.
5. Para remover alguém do suporte um dia:
   `delete from public.platform_admins where user_id = '<id>';`
   (a auditoria e as observações dela permanecem). Para promover a
   Super Admin, só você, manualmente:
   `update public.platform_admins set role = 'super_admin' where user_id = '<id>';`

## Limites conhecidos / próximos passos

- Reenvio de convite pelo suporte mostra o link para compartilhar
  manualmente, com botão de copiar; após copiar, ao ocultar ou quando
  o prazo de 48 horas vence, o link some da tela (ocultação visual: o
  link copiado continua válido para o aceite). O envio formal por
  e-mail é feito pelo proprietário na tela de convite — ver
  [onboarding.md](onboarding.md).
- Login suspenso no provedor de autenticação (`banned_until`) só é
  diagnosticado; resolver é manual no Supabase, pelo Super Admin.
- A lista carrega até 5.000 barbearias de uma vez (hoje são poucas);
  paginação entra quando o volume pedir.
