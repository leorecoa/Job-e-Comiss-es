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

Hoje o arquivo contém apenas a impressão digital SHA-256 da **chave de
upload**. Isso basta para builds assinados localmente com essa chave.

### Passo obrigatório após o primeiro envio no Play Console

Quando o aplicativo é enviado pela primeira vez, o Google Play passa a assinar
o pacote distribuído com a chave do **Play App Signing**, cuja impressão
digital é diferente da chave de upload. Sem acrescentar essa segunda impressão
ao `assetlinks.json`, a versão instalada pela loja abre com a barra do
navegador visível.

1. No Play Console, abrir **Configuração → Integridade do aplicativo** e copiar
   a impressão digital SHA-256 do certificado de assinatura do aplicativo
   (Play App Signing).
2. Acrescentar essa impressão ao array `sha256_cert_fingerprints` de
   `public/.well-known/assetlinks.json`, mantendo a impressão da chave de
   upload.
3. Publicar a alteração e confirmar que
   `https://www.jobecomissoes.com.br/.well-known/assetlinks.json` responde o
   JSON atualizado.
4. Reinstalar o aplicativo pela faixa de teste e confirmar a abertura em tela
   cheia, sem barra do navegador.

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
