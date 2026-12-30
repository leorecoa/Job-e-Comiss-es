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
- O passe é genérico, com a cara da barbearia dona do cartão: nome como
  título e emissor, logo, capa e cor próprios, saldo e regra atuais
  ("7 de 10 selos"), primeiro nome do cliente e QR para a página de
  selos. A marca da plataforma não domina o cartão do cliente.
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

- O emissor nasce em modo demo: só contas de teste listadas salvam o
  cartão. Cliente real só depois do perfil comercial aprovado e do
  acesso de publicação concedido pelo Google.
- O saldo do cartão é o do momento em que o link de salvar é gerado.
  Atualizar o saldo já salvo quando um selo é lançado ou resgatado é a
  etapa seguinte, pela API da Google Wallet com a mesma conta de
  serviço.
- Nenhuma migração é necessária: o passe deriva do cartão e do programa
  já existentes.
