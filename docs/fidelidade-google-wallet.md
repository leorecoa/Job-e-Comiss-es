# Fidelidade: cartão de selos na Google Wallet

O cartão de selos da página pública (`/selos/<token>`) também pode ser
salvo na Google Wallet do cliente Android. O iPhone continua usando a página web, sem custo de plataforma.

## Como funciona

- Na página pública de selos, o cliente Android vê o botão
  "Adicionar à Google Wallet" (alvo de toque de 44px), com estado de
  carregando e erro claro com tentar de novo se a carteira estiver
  indisponível. No iPhone o botão não aparece, porque a carteira do
  Google não salva lá: uma explicação curta orienta guardar o link,
  que continua mostrando os selos atualizados.

- Rota do servidor: `POST /api/public-booking/loyalty-wallet`, com o
  mesmo token do link de selos no corpo da requisição.
- O token vira resumo SHA-256 no servidor e só o resumo consulta o
  banco, igual à leitura pública do cartão. Token inválido, programa
  desligado ou barbearia inativa devolvem o mesmo "não encontrado".
- O passe é genérico e claro, no editorial do sistema (fundo claro
  `#fbfaf6`, texto escuro legível), com a cara da barbearia dona do
  cartão no objeto do passe (é onde a Google Wallet lê a identidade
  do cartão genérico; na classe esses campos são ignorados e o cartão
  fica cinza): logo discreta, nome e a capa da barbearia como faixa
  fotográfica, saldo e regra atuais ("7 de 10 selos"), primeiro nome
  do cliente e QR para a página de selos. A cor da barbearia não é
  mais o fundo do cartão; ela aparece na logo e na capa da loja. Sem
  capa cadastrada nenhuma imagem da plataforma substitui a foto da
  loja, e sem logo o nome sustenta a identidade sobre o fundo claro.
- A resposta é o link oficial de salvar
  (`https://pay.google.com/gp/v/save/<jwt>`), assinado no servidor com
  a conta de serviço. Nenhum segredo entra em log ou resposta.

## Configuração (painéis, nunca em chat)

Sem as três variáveis abaixo, a rota responde `503 WALLET_UNAVAILABLE`
e a página de selos continua sendo o cartão do cliente, sem sucesso
falso:

| Variável | Valor |
| --- | --- |
| `GOOGLE_WALLET_ISSUER_ID` | Código do emissor no Google Pay & Wallet Console |
| `GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL` | E-mail da conta de serviço (`...iam.gserviceaccount.com`) |
| `GOOGLE_WALLET_SERVICE_ACCOUNT_PRIVATE_KEY` | Chave privada PEM da conta de serviço (o servidor normaliza `\n` escapado, aspas ao redor e arquivo JSON inteiro colado) |

Passos do responsável:

1. Google Cloud: criar ou escolher o projeto, habilitar a
   **Google Wallet API**.
2. Criar uma conta de serviço, gerar a chave JSON e guardar o arquivo
   fora do repositório.
3. Google Pay & Wallet Console → **Usuários**: convidar o e-mail da
   conta de serviço como desenvolvedor do emissor.
4. Vercel → projeto → Settings → Environment Variables (Production):
   colar as três variáveis acima e redeployar.

## Estado e limites

- A publicação do emissor foi aprovada pelo Google em 31 de dezembro
  de 2026 (perfil comercial e acesso de publicação concedidos). O
  salvamento por cliente real ainda precisa ser confirmado em tela
  real antes de divulgar amplamente.
- O saldo do cartão nasce com o valor do momento em que o link de
  salvar é gerado e acompanha os lançamentos seguintes pela
  sincronização descrita abaixo.
- O passe deriva do cartão e do programa já existentes. A migração
  078, aplicada em produção em 31 de dezembro de 2026 com backup
  antes, cria o histórico de passes aposentados descrito abaixo.
  Não reaplicar.

## Atualização de saldo

- Ao lançar selo, selo de indicação ou resgatar o corte grátis em
  Gestão → Fidelidade, o painel pede ao servidor
  (`POST /api/public-booking/loyalty-wallet-sync`, com a sessão da
  equipe) para atualizar o passe já salvo na carteira do cliente:
  saldo, regra e a aparência clara com a cara da barbearia (fundo
  claro editorial, logo discreta, nome e capa como faixa) são
  reaplicados no objeto do passe pela API da Google Wallet, com a
  mesma conta de serviço. O cartão já salvo ganha a aparência nova
  nessa atualização, sem o cliente salvar de novo; capa ou logo
  removidas saem do passe na mesma sincronização.
- O cartão só é atualizado se a leitura com a sessão enxergar o cartão,
  ou seja, só a equipe da própria barbearia sincroniza os seus cartões.
- O selo gravado é a verdade e a carteira é o espelho: se a carteira
  estiver indisponível, o lançamento continua valendo, a página de
  selos mostra o saldo atualizado e a sincronização responde
  `synced: false` com código claro (`WALLET_UNAVAILABLE`,
  `WALLET_PASS_NOT_SAVED` para cliente que ainda não salvou o cartão,
  `WALLET_SYNC_FAILED` em falha do Google), sem sucesso falso.
- Repetir a sincronização com o mesmo saldo só reaplica os mesmos
  campos: nada duplica.
- Criar cartão de telefone que já tem cartão não troca nada em
  silêncio: o painel mostra o cartão existente e só gera link novo com
  confirmação explícita.
- Falha de sincronização do saldo tem nova tentativa curta e aviso
  claro à equipe, com botão para sincronizar de novo; o selo gravado
  nunca é desfeito pela carteira.
- Gerar um link de selos novo troca o resumo do token e inativa o
  passe salvo antigo, para ele não ficar ativo com QR morto e saldo
  congelado: antes da rotação o servidor inativa o passe atual do
  cartão e, com a migração 078 aplicada, a rotação registra o passe
  anterior no histórico de aposentados para nova tentativa nas
  sincronizações seguintes até confirmar. Passe que o cliente nunca
  salvou conta como resolvido. O passe inativado mantém fundo claro,
  logo e nome da barbearia e avisa para salvar pelo link novo; se a
  inativação
  não confirmar, o painel avisa a equipe sem sucesso falso e o link
  novo continua valendo.


## Atualização de todos os passes e limites

- Salvar a regra de selos ou a identidade da barbearia reaplica regra,
  fundo claro, logo, nome e capa em todos os passes já salvos.
  Programa desligado marca o passe como pausado, mantendo logo, nome
  e capa da barbearia sobre o fundo claro; logo ou capa removidas
  saem do cartão.
- O link de salvar expira em dez minutos. As rotas públicas de selos
  têm limite de taxa por origem.
- Excluir a conta do proprietário encerra a fidelidade: antes de
  apagar qualquer dado, o servidor inativa todos os passes salvos da
  barbearia (atuais e aposentados pendentes) com a cara da barbearia
  dona e o aviso de encerramento; falha da carteira impede a
  exclusão sem apagar nada, com código claro e nova tentativa. A
  migração 079, aplicada em produção em 31 de dezembro de 2026 com
  backup antes, faz a exclusão apagar programa, cartões, eventos e
  histórico no banco. Não reaplicar.
  Ver [exclusao-de-conta.md](exclusao-de-conta.md).
- O link do cliente continua sendo a credencial do cartão: quem tem o
  link ou a foto do QR vê saldo e primeiro nome. Expirar ou rotacionar
  esse token quebraria o passe salvo; qualquer mudança nesse desenho
  exige decisão explícita do responsável.

## Recado manual e localização

- Em Gestão → Fidelidade, somente o proprietário envia recado curto
  (título até 60 caracteres, mensagem até 240, sem link), escolhendo
  todos os cartões já salvos na Google Wallet ou um cliente
  específico, com confirmação explícita antes do envio. Para todos, o
  servidor publica a mensagem na classe do passe; para um cliente,
  publica no objeto do passe dele. Nos dois casos usa
  `TEXT_AND_NOTIFY`, visível nos detalhes por sete dias.
- Não há nova tentativa automática: repetir poderia duplicar o recado
  e gastar a cota do Google, de até 3 avisos por passe em 24 horas.
  Cota estourada, nenhum cartão salvo e programa desligado voltam com
  código claro, sem sucesso falso.
- Entrega não é garantida: o aviso no celular depende de notificações
  da Google Wallet ligadas no aparelho do cliente, e o texto da tela
  de bloqueio é controlado pelo Google.
- Ao enviar o recado, o servidor também publica `merchantLocations`
  na classe quando há coordenadas exatas já cadastradas: link
  completo do Google Maps nas avaliações com `!3d` latitude e `!4d`
  longitude, consulta só com coordenadas, ou `(latitude, longitude)`
  no fim do endereço. Link curto e endereço em texto livre não geram
  localização inventada; sem coordenada exata, a localização anterior
  é limpa. Campo próprio de latitude/longitude no painel exige
  migração futura com backup e aprovação explícita.
- O aviso de proximidade depende de notificações ligadas e de
  localização precisa sempre permitida para a Google Wallet. Raio,
  tempo de permanência e texto do aviso são definidos pelo Google,
  sem garantia de exibição.
- Recado automático para quem ficou 30 dias sem vir e lista dos
  melhores clientes não fazem parte desta entrega: automação exige
  fila agendada, consentimento e controle de frequência próprios.
