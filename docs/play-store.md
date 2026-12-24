# Aplicativo Android e Google Play

O aplicativo Android é um Trusted Web Activity (TWA): ele abre o site de
produção em tela cheia, sem barra do navegador, a partir do mesmo código da
web. Não existe uma segunda base de código para o aplicativo.

## Identidade definitiva

- **Pacote:** `br.com.jobecomissoes.app` (definitivo; o nome do pacote não pode
  ser alterado depois da publicação na loja).
- **URL inicial:** `https://www.jobecomissoes.com.br/?origem=app-android`. O
  parâmetro `origem=app-android` marca a sessão aberta pelo aplicativo; nessa
  sessão, plano e histórico são apenas para consulta e nenhuma assinatura ou
  pagamento é conduzido dentro do aplicativo.
- **Domínio vinculado:** `www.jobecomissoes.com.br`.

## Vínculo de domínio (Digital Asset Links)

O arquivo `public/.well-known/assetlinks.json` é publicado em
`https://www.jobecomissoes.com.br/.well-known/assetlinks.json` e declara que o
pacote `br.com.jobecomissoes.app` pode abrir os links do domínio em tela cheia
(`delegate_permission/common.handle_all_urls`).

O arquivo contém as duas impressões digitais SHA-256 do aplicativo:

- a da **chave de upload**, que assina os builds gerados localmente;
- a do certificado de assinatura do **Play App Signing**, que assina o pacote
  distribuído pela Google Play desde o primeiro envio no Play Console
  (corrigida em 2026-12-24 para o certificado de assinatura exibido no
  Play Console; o valor anterior não correspondia ao certificado do pacote
  distribuído e a verificação de vínculo falhava, abrindo o aplicativo com
  barra do navegador).

Com as duas impressões declaradas, tanto a versão instalada pela loja quanto
builds assinados localmente abrem em tela cheia, sem barra do navegador. Se a
chave de assinatura do Play App Signing for rotacionada no futuro, a nova
impressão deve ser acrescentada ao array `sha256_cert_fingerprints` antes da
rotação, mantendo as anteriores durante a transição.

## Regras de manutenção

- O rewrite da SPA em `vercel.json` exclui `/.well-known/` e `/api/`, para que
  o arquivo seja servido como JSON estático e nunca como a página da aplicação.
- O contrato do arquivo (relação, namespace, pacote e formato das impressões) é
  validado por `tests/unit/assetlinks.test.ts` na CI.
- Nenhuma chave privada, senha de keystore ou credencial entra neste
  repositório; apenas impressões digitais públicas de certificados.

## Endereços públicos para a loja

- **Política de privacidade:** `https://www.jobecomissoes.com.br/privacidade`
- **Exclusão de conta (web, sem login):**
  `https://www.jobecomissoes.com.br/excluir-conta`

As duas páginas abrem sem sessão e sem inicializar o painel. A exclusão
dentro do aplicativo fica em Gestão → Conta (proprietário) e no fim do
painel do barbeiro (profissional); o desenho completo está em
[exclusao-de-conta.md](exclusao-de-conta.md).
