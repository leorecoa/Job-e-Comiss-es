# Exclusão de conta

Exclusão da própria conta dentro do sistema, com página pública de
orientação em `/excluir-conta` e política de privacidade em
`/privacidade`. Atende à LGPD e à exigência das lojas de aplicativo de
oferecer exclusão dentro do app e um caminho web sem login.

## Onde fica

- **Proprietário:** Gestão → Conta → Excluir minha conta (também na tela
  de criação da barbearia, antes do onboarding).
- **Profissional:** fim do painel do barbeiro (também na tela de vínculo
  pendente).
- **Sem acesso à conta:** página pública `/excluir-conta`, com o canal de
  contato publicado.

## Confirmação forte

A tela mostra o que some e o que é retido, exige digitar `EXCLUIR` e a
senha atual. O endpoint `POST /api/account/delete` valida a sessão no
servidor, confere a senha no provedor de autenticação e só então executa.
Nenhum id de usuário é aceito do corpo da requisição: só a própria conta
pode ser excluída. A senha nunca é gravada nem registrada.

## Sequência no servidor

1. Freio de tentativas de senha no banco (migração 063): 5 senhas
   incorretas em 15 minutos bloqueiam novas conferências por
   15 minutos (`429 ACCOUNT_DELETION_PASSWORD_RATE_LIMITED`), para
   sessão roubada não testar senhas sem limite.
2. Conferência da senha atual no provedor de autenticação.
3. Inativação dos passes de selos na Google Wallet do proprietário:
   cartões atuais e passes aposentados ainda pendentes (histórico da
   migração 078, quando aplicada) são marcados inativos com a cara da
   barbearia dona, antes de qualquer dado ser apagado — depois da
   anonimização não haveria caminho para inativar o passe salvo, que
   seguiria ativo com marca e saldo. Falha da carteira impede a
   exclusão sem apagar nada (`502
   ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED`) e repetir a chamada
   tenta de novo; passe nunca salvo conta como resolvido e
   barbearia sem cartões não depende da carteira.
4. Cancelamento da recorrência e da cobrança avulsa da diferença
   proporcional pendente no provedor de cobrança, com confirmação
   registrada no banco. Falha do provedor impede a exclusão
   (`502 ACCOUNT_DELETION_PROVIDER_CANCEL_FAILED`), sem apagar nada e
   sem deixar cobrança órfã. Quem já cancelou com agendamento é
   liberado sem esperar a data efetiva.
5. Função transacional `delete_own_account_data` (migrações 055/063/079),
   executável apenas por `service_role`, apaga ou anonimiza os dados.
   Ela bloqueia qualquer recorrência viva (teste, aguardando
   pagamento, inadimplente, ativa ou pausada) sem cancelamento
   confirmado no provedor.
6. Purga dos arquivos de imagem no bucket `barbershop-branding`
   (prefixo da barbearia ou do profissional).
7. Exclusão do usuário de autenticação pela API administrativa; perfil e
   papel de plataforma caem por cascata.

A migração 055 está aplicada em produção e a exclusão dentro do
sistema está ativa. Falha depois do
banco responde `502 ACCOUNT_DELETION_INCOMPLETE`; repetir a chamada
conclui, porque a função é idempotente.

## O que é apagado, anonimizado e retido

### Profissional

- **Apagado:** conta de acesso, foto, jornada, folgas e convites ligados
  à pessoa. Lançamentos de selos que ele fez perdem o vínculo com a
  pessoa; os cartões continuam com a barbearia.
- **Anonimizado:** registro do profissional e retratos de nome em
  atendimentos, vales e pagamentos de comissão.
- **Retido com a barbearia:** dados dos clientes e valores da operação,
  sem o nome do profissional.

### Proprietário

- **Apagado:** conta de acesso, agendamentos futuros, convites,
  mensagens e telefones de opt-out, notas de suporte, trilha financeira
  da barbearia, jornada e folgas da equipe, imagens da barbearia e a
  fidelidade inteira: programa, cartões (nome, telefone e resumo do
  token dos clientes), livro de eventos de selos e histórico de
  passes aposentados. Selo não é valor fiscal a reter; os valores
  financeiros seguem retidos anonimizados, como abaixo. Os passes
  salvos na Google Wallet são inativados antes, na sequência do
  servidor.
- **Anonimizado:** barbearia (desativada, link público encerrado),
  profissionais, clientes dos atendimentos restantes e fechamentos
  mensais (só o total agregado permanece).
- **Retido sem identificação:** valores de atendimentos, comissões,
  vales, pagamentos de comissão e o livro de cobranças da assinatura,
  pelo prazo de obrigações fiscais e trabalhistas.
- **Contas da equipe:** não são apagadas; os profissionais apenas perdem
  o vínculo com a barbearia.

### Bloqueios, sem apagar nada

- Recorrência viva sem cancelamento confirmado no provedor
  (`ACCOUNT_DELETION_SUBSCRIPTION_ACTIVE`): o servidor tenta cancelar
  no provedor antes de apagar; se o provedor recusar ou estiver fora,
  a exclusão não prossegue e pode ser repetida.
- Muitas senhas incorretas seguidas
  (`ACCOUNT_DELETION_PASSWORD_RATE_LIMITED`): aguardar a janela de
  15 minutos.
- Falha ao inativar os passes de selos na Google Wallet
  (`ACCOUNT_DELETION_WALLET_INACTIVATION_FAILED`): nada é apagado e a
  exclusão pode ser repetida; sem isso, o passe salvo seguiria ativo
  com marca e saldo de uma barbearia encerrada.
- Outro proprietário vinculado à mesma barbearia
  (`ACCOUNT_DELETION_OTHER_OWNER`): resolver o vínculo antes.

## Estado das migrações

A migração `20260809005500_account_deletion.sql` foi **aplicada em
produção em 2026-12-21**, com backup prévio e autorização explícita,
histórico em 55 migrações (001–055). A função
`delete_own_account_data` é executável apenas por `service_role`;
anônimo e usuário autenticado não a executam diretamente. **Não
reaplique** o arquivo.

A migração 079, que faz a função apagar também a fidelidade do
proprietário, está preparada e ainda não aplicada em produção:
aplicar somente com backup antes e aprovação explícita, como as
demais. A inativação dos passes na Google Wallet já funciona sem ela;
a parte de apagar cartões, eventos e programa no banco só vale
depois da aplicação. Sem a migração 078, o histórico de passes
aposentados não existe e a inativação cobre os cartões atuais.

## Testes

- `tests/security/account-deletion.test.ts`: confirmação forte, senha
  conferida antes de apagar, só a própria conta, indisponibilidade sem a
  migração, bloqueios e sequência completa com dados fictícios.
- `tests/security/account-deletion-provider.test.ts`: freio de senha,
  cancelamento da recorrência no provedor antes de apagar, falha do
  provedor impedindo a exclusão e cancelamento agendado liberado.
- `tests/unit/account-deletion-panel.test.tsx`: avisos por papel e regra
  de liberação do botão.
- `tests/security/account-deletion-loyalty.test.ts`: passes atuais e
  aposentados inativados antes de apagar, falha da carteira impedindo
  a exclusão sem apagar nada, barbearia sem cartões sem depender da
  carteira, histórico ausente antes da 078 e profissional sem tocar
  nos cartões.
- `supabase/tests/account_deletion_loyalty_test.sql` (pgTAP no portão
  da CI): proprietário com cartões sem dado de fidelidade recuperável,
  outra barbearia intacta, repetição idempotente e profissional
  perdendo só o vínculo dos lançamentos.
- `tests/unit/public-info-pages.test.tsx`: páginas públicas de privacidade
  e exclusão renderizam sem login, sem e-mail inventado, e as rotas montam
  sem inicializar o painel.
