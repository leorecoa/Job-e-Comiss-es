# Rollback e revogação de chaves

Procedimento operacional para voltar um deploy, trocar variáveis de
ambiente e revogar credenciais dos serviços usados pelo Job & Comissões.
Este documento cita somente nomes de variáveis e telas: nenhum valor de
segredo é registrado aqui, em chat, em print ou em pull request. Todo
valor novo é colado direto no painel do serviço correspondente.

## Princípios

1. **Gerar o novo antes de revogar o antigo**, sempre que o serviço
   permitir duas credenciais ativas ao mesmo tempo. Assim a troca não
   derruba a produção no meio do caminho.
2. **Variável nova só vale no deploy seguinte.** Depois de editar
   qualquer variável na Vercel, faça um novo deploy de produção e
   confira o comportamento antes de revogar a credencial antiga.
3. **Segredo de servidor só em Production.** Variáveis sem prefixo
   `VITE_` (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`,
   `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `ASAAS_ENV`,
   `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`) não existem no ambiente
   Preview. Só variáveis públicas com prefixo `VITE_` podem estar no
   Preview, porque elas são embutidas no pacote do navegador.
4. **Variável marcada como Sensitive não pode ser lida de volta**, nem
   pelo dono da conta. Se o valor for perdido, o caminho é gerar um
   novo no serviço de origem e substituir.
5. **Rollback de código não desfaz dado.** Voltar um deploy não reverte
   migração aplicada, cobrança registrada nem assinatura alterada no
   provedor; esses itens têm procedimento próprio abaixo.

## Voltar um deploy (Vercel)

1. Na Vercel, abra o projeto e a lista de deployments de produção.
2. Escolha o último deployment anterior com estado `READY` e use a ação
   de promover/rollback para ele voltar a atender o domínio.
3. Confira o domínio público, a tela de acesso e os logs de runtime do
   deployment promovido.
4. Se o problema era variável de ambiente, corrija a variável e faça um
   deploy novo a partir da `main`; promover deployment antigo não troca
   valor de variável já gravado no deployment promovido.
5. Registre o ocorrido e corrija na `main` com pull request próprio;
   rollback é contenção, não correção definitiva.

## Trocar ou voltar variáveis na Vercel

1. Vercel → projeto → Settings → Environment Variables.
2. Edite somente o ambiente **Production** para segredo de servidor;
   confira que o mesmo nome não existe em Preview.
3. Marque segredo de servidor como **Sensitive** ao criar ou substituir.
4. Faça um novo deploy de produção e confira: página pública, acesso da
   equipe e, para variáveis de cobrança, o alerta de saúde em
   Gestão → Plano (ele some quando a configuração está completa).
5. Só então revogue a credencial antiga no serviço de origem.

## Revogar a chave do Asaas

1. No painel do Asaas do ambiente certo (sandbox e produção são contas e
   chaves separadas), gere uma chave de API nova.
2. Cole o valor novo em `ASAAS_API_KEY` (Production, Sensitive) na
   Vercel e faça um novo deploy.
3. Confira Gestão → Plano sem alerta de configuração e, em sandbox,
   uma assinatura de teste completa antes de considerar a troca pronta.
4. No painel do Asaas, desative/exclua a chave antiga.
5. Em emergência (suspeita de vazamento), desative a chave antiga
   primeiro e aceite a cobrança indisponível até o deploy com a chave
   nova: o sistema falha fechado e a agenda continua funcionando.

## Trocar o token do webhook do Asaas

1. No Asaas, abra Integrações → Webhooks e gere um token novo para o
   webhook do sistema (o token tem de 32 a 255 caracteres e nunca é a
   chave de API).
2. Cole o mesmo valor em `ASAAS_WEBHOOK_TOKEN` (Production, Sensitive)
   na Vercel e faça um novo deploy.
3. Reenvie um evento pelo histórico do webhook e confira a resposta
   `200`; token divergente responde `401` e nada é aplicado, e token
   ausente na Vercel responde `503` sem processar.
4. Para parar o processamento por completo, desative o webhook no
   painel do Asaas; os eventos ficam na fila do provedor e podem ser
   reenviados depois, sem aplicar duas vezes.

## Cancelar e estornar uma cobrança de teste

1. Cancele a assinatura pela tela de planos do dono (ou, se ela foi
   criada fora do sistema, direto no painel do Asaas) e confira o
   estado cancelado no sistema.
2. No painel do Asaas, abra a cobrança paga e use a ação de estorno da
   cobrança; confira o estado estornado no provedor.
3. Confira o livro de cobranças e o histórico do dono: o estorno é
   registrado como evento novo, sem apagar a cobrança original.
4. Não exclua cobrança paga para "limpar" teste: exclusão não estorna
   valor nem cancela assinatura.

## Revogar credencial do Supabase

1. **Chave de serviço (`SUPABASE_SERVICE_ROLE_KEY`):** no painel do
   Supabase, nas configurações de API do projeto, gere/rotacione a
   chave secreta de serviço, cole o valor novo na Vercel (Production,
   Sensitive), faça um novo deploy e confira acesso, agendamento
   público e Gestão → Plano antes de considerar a antiga revogada.
   Nunca coloque essa chave em Preview nem em variável `VITE_`.
2. **Chave pública (`VITE_SUPABASE_ANON_KEY`):** ao rotacionar, atualize
   a variável na Vercel e faça um novo deploy, porque ela é embutida no
   pacote do navegador no build.
3. **Token pessoal de acesso (CLI/painel):** revogue em
   Account → Access Tokens no painel do Supabase; isso não afeta as
   chaves do projeto em produção.
4. **Segredo de assinatura de sessão (JWT):** rotacionar derruba as
   sessões existentes de todo mundo; só em emergência confirmada, com
   aviso prévio e janela combinada.

## Chave do Stripe encontrada fora do lugar

O produto não usa Stripe. Se uma chave do Stripe aparecer em variável
de outro serviço ou em ambiente errado:

1. Remova o valor da variável onde ele estava e faça um novo deploy.
2. No painel do Stripe, em Developers → API keys, revogue/rotacione a
   chave exposta e confira os logs de uso da conta.
3. Confira que `ASAAS_API_KEY` contém somente a chave do Asaas do
   ambiente declarado em `ASAAS_ENV`.

## Rotacionar o Turnstile

1. No painel da Cloudflare, abra o widget do Turnstile do agendamento
   público e rotacione a chave secreta.
2. Cole o valor novo em `TURNSTILE_SECRET_KEY` (Production, Sensitive)
   na Vercel. Se o widget for recriado, atualize também
   `VITE_TURNSTILE_SITE_KEY` com a chave pública nova.
3. Faça um novo deploy e teste o agendamento público até a confirmação;
   sem a chave secreta válida, o agendamento falha fechado.

## Senha mínima do cadastro

A senha nova (cadastro e troca) exige no mínimo 8 caracteres no cliente
(`PASSWORD_MIN_LENGTH`) e em `supabase/config.toml`
(`minimum_password_length`). No projeto hospedado, o mesmo mínimo
precisa estar na configuração de autenticação do painel do Supabase;
alterar só o repositório não muda o projeto em produção. Quem já tem
senha menor continua entrando normalmente: o mínimo vale somente ao
criar ou trocar a senha.

## Conferência final de qualquer revogação

- Produção no ar no deployment esperado e domínio respondendo.
- Acesso da equipe, agendamento público e Gestão → Plano sem alerta de
  configuração.
- Nenhum segredo de servidor presente no ambiente Preview.
- Credencial antiga desativada no serviço de origem.
- Registro do que foi trocado (nomes e telas, nunca valores) no
  histórico operacional.
