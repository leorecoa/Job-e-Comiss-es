# Cobrança Asaas — integração e telas do dono (etapas E2 + E3)

Assinatura recorrente via Asaas (Pix ou cartão), ligada à fundação da E1
(`docs/billing-foundation.md`). **Sem as chaves configuradas, nada muda:**
os endpoints respondem "indisponível", nenhuma barbearia é cobrada e quem
barbearias parceiras fundadoras seguem sem cobrança por registro explícito.

## O que foi ligado

| Peça | Onde |
| --- | --- |
| Cliente Asaas (só servidor) | `api/billing/_asaas.ts` |
| Assinar / trocar plano / cancelar (dono autenticado) | `POST /api/billing/subscription` |
| Webhook do Asaas (token + idempotente) | `POST /api/billing/webhook` |
| Saúde da cobrança (só booleanos, dono autenticado) | `GET /api/billing/health` (`api/billing/health.ts`) |
| Histórico de cobranças do dono | `GET /api/billing/history` (`api/billing/history.ts`) + seção na tela de planos |
| RPCs `service_role` + registro de eventos | `supabase/migrations/20260809004400_billing_asaas_integration.sql` |
| Testes com mocks | `tests/security/billing-asaas.test.ts`, `tests/security/billing-health.test.ts`, `supabase/tests/billing_asaas_integration_test.sql` |
| Tela de planos do dono + avisos | `components/OwnerBillingPanel.tsx`, `components/SubscriptionNoticeBanner.tsx` |
| Bloqueio suave interno + limite de barbeiros | `supabase/migrations/20260809004500_billing_soft_block_owner_screens.sql` |
| Troca proporcional/agendada + cancelamento no fim do período | `supabase/migrations/20260809005900_billing_plan_change_and_scheduled_cancellation.sql` |
| Reserva de operação que cria cobrança no provedor | `supabase/migrations/20260809006100_billing_provider_operation_reservation.sql` |
| Robustez do webhook (fase 2): pendente reprocessável + ordem | `supabase/migrations/20260809004600_billing_webhook_robustness.sql` (**aplicada em produção em 2026-12-18**) |

Fluxo: o dono assina → o servidor valida a sessão Supabase e deriva a
barbearia do perfil → preço/limite/teste vêm de `commercial_plans` no banco
(Essencial R$ 59,90/mês até 2 barbeiros; Equipe R$ 89,90/mês até 5; Rede R$ 129,90/mês para 6+, por contato) → reserva a
barbearia no banco (migração 057; tentativa simultânea é recusada sem criar
segunda assinatura) → cria o cliente
e a assinatura no Asaas com `externalReference` = id da barbearia → primeira
cobrança só depois dos 14 dias de teste. No Pix, a cobrança chega para o
dono pagar; no cartão, ele informa o cartão na fatura hospedada do Asaas
(`invoiceUrl`) — número de cartão nunca passa pelo nosso servidor.

Webhook (token validado, cada evento aplicado uma única vez):

- `PAYMENT_CONFIRMED` / `PAYMENT_RECEIVED` → `active` + novo período mensal,
  somente depois de conferir o valor: o valor bruto da cobrança
  (`originalValue` quando há multa/juros, senão `value`; nunca o líquido
  `netValue`) precisa alcançar o preço contratado da assinatura (migração 075). Abaixo do
  preço, o evento não ativa nem renova: responde `200` com
  `ignored_value_mismatch`, a cobrança entra no livro, a pendência de
  reconciliação fica registrada no banco (migração 063) e o alerta
  `BILLING_WEBHOOK_VALUE_MISMATCH` (plano, esperado e recebido, sem dado
  pessoal) acompanha. Payload sem valor também não ativa: responde
  `ignored_value_missing` com pendência registrada e alerta
  `BILLING_WEBHOOK_VALUE_MISSING`. Se a leitura do preço esperado
  estiver indisponível, responde `503` para o provedor reenviar, sem
  ativar sem conferência e sem piso de outro plano (alerta
  `BILLING_WEBHOOK_VALUE_CHECK_UNAVAILABLE`): plano maior nunca renova
  pagando o menor durante falha de leitura. O preço esperado é lido
  pela RPC `billing_subscription_expected_price` (migração 059, com o
  downgrade agendado pelo vencimento) e, antes dela, pela
  `billing_subscription_plan_price` (057).
- `PAYMENT_OVERDUE` → `past_due` + tolerância de 3 dias (`grace_until`);
- `SUBSCRIPTION_DELETED` / `SUBSCRIPTION_INACTIVATED`
  → `canceled` + dados mantidos por 30 dias; com cancelamento agendado
  (migração 059), não antecipa o fim do teste/período pago.
- Cobrança avulsa da diferença proporcional do upgrade (sem assinatura
  vinculada) → libera o plano maior no banco e atualiza o valor da
  recorrência; abaixo do valor calculado não libera e gera pendência
  registrada. Se atualizar a recorrência no provedor falhar depois de
  liberar o plano maior, a pendência é registrada e o webhook responde
  `503`: o provedor reenvia o evento e a atualização é repetida sem
  liberar duas vezes — nunca plano maior pagando o menor em silêncio.
- `PAYMENT_REFUNDED` / `PAYMENT_RECEIVED_IN_CASH_UNDONE` /
  `PAYMENT_CHARGEBACK_REQUESTED` / `PAYMENT_CHARGEBACK_DISPUTE` → a
  assinatura volta a `past_due` com tolerância de 3 dias e a pendência
  de reconciliação fica registrada (migração 063); cancelamento já
  agendado tem o fim antecipado para agora, com a mesma tolerância.
  Estorno ou chargeback de ciclo antigo, com o período vigente já pago
  cobrindo, gera só a pendência de reconciliação e não rebaixa quem já
  pagou a renovação (migração 073). Estorno parcial, estorno em
  processamento e reversão de chargeback
  geram pendência sem mudar o estado automaticamente. Estorno da
  cobrança avulsa da diferença proporcional gera pendência para
  reconciliação manual, sem reverter o plano automaticamente.
- `PAYMENT_DELETED` → registrado sem efeito (fase 2): excluir uma cobrança
  não cancela a assinatura nem pausa a agenda.
- Qualquer outro evento autenticado (ex.: `PAYMENT_CHECKOUT_VIEWED`) →
  registrado sem efeito (`ignored_event`) e resposta `200`, para não travar
  a fila do Asaas. O `id` real do evento tem o formato
  `evt_<hash>&<sequência>`; o separador `&` é normalizado para `_` ao
  persistir, preservando a idempotência.

Aplicativo Android (Trusted Web Activity): a sessão aberta pelo aplicativo é
detectada pelo referrer `android-app://` da primeira navegação e pelo marcador
`origem=app-android` da URL inicial do pacote, persistidos na sessão
(`utils/appRuntime.ts`). Nesse contexto a interface não conduz a pagamento:
Gestão → Plano mostra estado e histórico apenas para consulta, sem cartões de
plano, preços, forma de pagamento, CPF/CNPJ, botões de assinar/trocar/cancelar
ou links de fatura; avisos de teste, tolerância, bloqueio e cancelamento ficam
informativos, sem botão; o limite de barbeiros e a página comercial também não
conduzem a compra ou contato comercial. Nenhum texto instrui pagar fora do
aplicativo. Na web, incluindo o PWA instalado pelo navegador, o fluxo atual
permanece intacto. A detecção é apenas de apresentação e não substitui
nenhuma validação no servidor.

Histórico de cobranças (fase 2): em Gestão → Plano, o dono vê as últimas
cobranças da própria assinatura (valor, vencimento, estado em português,
forma de pagamento e link da fatura hospedada). O servidor deriva a
barbearia do perfil — nenhum id é aceito da requisição — e devolve só
cobranças sanitizadas do Asaas, sem dado de cartão/CPF/cliente. Sem chave
configurada ou sem assinatura, a seção simplesmente não aparece.

Robustez (fase 2, migração 046): evento que chega antes de a assinatura ser
gravada fica **pendente** (`pending_unknown_subscription`), não é consumido
como duplicado — é reaplicado automaticamente quando a assinatura é gravada
e reprocessa a cada reenvio do Asaas (inclusive linhas antigas
`ignored_unknown_subscription`). O pendente guarda a cobrança e o valor
bruto (migração 073) e a reaplicação confere o valor contra o preço do
plano antes de ativar: abaixo do preço não ativa e gera pendência de
reconciliação; sem valor gravado também não ativa. Evento antigo/fora de ordem não regride
estado mais novo: vencimento com período já pago, vencimento durante teste
vigente, pagamento de ciclo antigo com tolerância de ciclo mais novo e
evento de assinatura antiga após reassinar viram `ignored_stale_event`, sem
tocar no estado atual. Todo evento não casado gera alerta estruturado nos
logs da Vercel (`BILLING_WEBHOOK_UNMATCHED`, só id/tipo/resultado/
tentativas — sem payload, token ou dado pessoal).

## Passo a passo para o Leandro (sandbox primeiro)

> Nunca cole chave ou token no chat, no GitHub ou em print. Chave vai só
> direto no painel da Vercel.

### 1. Migrações E1 + E2 + E3 e robustez do webhook (aplicadas em produção)

Em produção, as migrações 043–046 já estão aplicadas (046 em
2026-12-18); não as reaplique. Em um ambiente novo, no painel do
Supabase → **SQL Editor**, rode, nessa ordem, o conteúdo de
`supabase/migrations/20260809004300_billing_foundation.sql`, depois o de
`supabase/migrations/20260809004400_billing_asaas_integration.sql` e por
fim o de `supabase/migrations/20260809004500_billing_soft_block_owner_screens.sql`
e, por último, o de
`supabase/migrations/20260809004600_billing_webhook_robustness.sql` (fase 2:
pendente reprocessável e guardas de ordem do webhook).
Sem isso, os endpoints de cobrança respondem indisponível e a tela de
planos mostra o estado como indisponível — a agenda segue funcionando.

### 2. Criar a conta Asaas de teste (sandbox)

1. Acesse o ambiente de testes do Asaas (**sandbox.asaas.com**) e crie uma
   conta — é separada da conta de verdade, com dinheiro fictício.
2. No painel, gere a **chave de API** do sandbox (menu do usuário →
   Integrações → Chave de API). Ela começa com `$aact_hmlg_`.
3. Guarde a chave só para colar na Vercel no passo 4. Não envie para ninguém.

### 3. Configurar o webhook no Asaas (sandbox)

1. No painel do sandbox: menu do usuário → **Integrações → Webhooks →
   Criar Webhook**.
2. **URL:** `https://SEU-DOMINIO/api/billing/webhook`
   (o domínio de produção da Vercel; o webhook precisa de HTTPS público).
3. **Token de autenticação:** clique em **Gerar token** (32+ caracteres).
   Esse token é diferente da chave de API — nunca use a chave de API aqui.
   Guarde para colar na Vercel como `ASAAS_WEBHOOK_TOKEN`.
4. **Versão da API:** 3. **Tipo de envio:** sequencial (`SEQUENTIALLY`).
5. **Eventos:** marque `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`,
   `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED`,
   `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_IN_PROGRESS`,
   `PAYMENT_RECEIVED_IN_CASH_UNDONE`, `PAYMENT_CHARGEBACK_REQUESTED`,
   `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`,
   `SUBSCRIPTION_DELETED` e `SUBSCRIPTION_INACTIVATED`. Os eventos de
   estorno e chargeback são tratados pelo código desde a migração 063;
   marcá-los no painel é configuração da conta do provedor.
6. Salve e deixe **habilitado**.

### 4. Colar as variáveis na Vercel (só servidor)

Projeto na Vercel → **Settings → Environment Variables**. Adicione, sem
prefixo `VITE_` (variável com `VITE_` vai para o navegador — proibido aqui):

| Variável | Valor (sandbox) |
| --- | --- |
| `ASAAS_API_KEY` | chave do sandbox (`$aact_hmlg_...`) |
| `ASAAS_WEBHOOK_TOKEN` | token gerado no webhook (passo 3) |
| `ASAAS_ENV` | `sandbox` |

Confira também que `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já existem
(são as mesmas do booking público). Depois, faça um novo deploy para as
variáveis valerem.

### 5. Testar no sandbox

1. Com uma barbearia de teste, assine um plano (Pix) — a assinatura nasce
   em teste de 14 dias, sem cobrança imediata.
2. No painel sandbox do Asaas, confirme cliente + assinatura criados com o
   valor do plano e vencimento no fim do teste.
3. Simule/pague a cobrança no sandbox e confira no Supabase
   (`tenant_subscriptions`) o status virar `active` com novo período.
4. Repita o envio do webhook (logs do Asaas) e confirme que nada muda
   (idempotência). Teste também cancelar e ver `canceled` + retenção 30 dias.

### 6. Ir para produção (só depois do sandbox aprovado)

1. Crie/ative a conta Asaas de verdade (**asaas.com**) e gere a chave de
   produção (começa com `$aact_prod_`) — é outra chave, de outro ambiente.
2. Repita o webhook na conta de produção (mesma URL, **token novo**).
3. Na Vercel, troque os três valores: `ASAAS_API_KEY` (produção),
   `ASAAS_WEBHOOK_TOKEN` (token de produção) e `ASAAS_ENV=production`.
4. Novo deploy e um teste real de valor baixo antes de divulgar.

## Segurança (resumo)

- Chave e token só em variáveis de servidor da Vercel; nunca `VITE_`,
  nunca no chat/Git/logs. Erros do Asaas são sanitizados (só código nosso).
- Webhook sem token configurado não processa nada (fail-closed); token
  errado = 401; comparação em tempo constante.
- Preço nunca vem do navegador; tenant nunca vem do corpo da requisição.
- CPF/CNPJ do dono vai só para o Asaas criar o cliente; não é gravado no
  nosso banco. Cartão é digitado só na página do Asaas.
- Antes de criar cliente no provedor, a assinatura procura um cliente já
  existente pelo `externalReference` (id da barbearia), dentro da reserva:
  tentativa anterior que criou o cliente e falhou antes de gravar o id
  não gera um cliente órfão novo a cada repetição — o mesmo cliente é
  reutilizado e o id é gravado na assinatura. Falha nessa busca
  interrompe a assinatura em vez de criar sem conferir.

## Fontes oficiais consultadas (docs.asaas.com)

- Autenticação (`access_token`, `User-Agent`, base URLs sandbox/produção):
  https://docs.asaas.com/docs/authentication-2
- Criar cliente (`POST /v3/customers`, `cpfCnpj`, `externalReference`):
  https://docs.asaas.com/docs/creating-customers
- Criar assinatura (`POST /v3/subscriptions`, `nextDueDate`, `cycle`):
  https://docs.asaas.com/docs/creating-a-subscription
- Cartão pela fatura hospedada (`invoiceUrl`):
  https://docs.asaas.com/docs/payments-via-credit-card
- Webhook (token no header `asaas-access-token`, entrega repetida):
  https://docs.asaas.com/docs/about-webhooks e
  https://docs.asaas.com/docs/create-new-webhook-via-web-application
- Eventos de cobrança: https://docs.asaas.com/docs/payment-events
- Eventos de assinatura: https://docs.asaas.com/docs/subscription-events

## Tela do dono e bloqueio suave (etapa E3)

Em **Gestão → Plano**, o dono vê o estado atual (teste grátis com dias
restantes, ativo com próxima cobrança, tolerância com data limite,
bloqueado, cancelado ou aguardando pagamento) e os dois planos:
**Essencial R$ 59,90/mês ou R$ 599,00/ano (1–2 barbeiros, sem
fidelidade/Google Wallet/avaliações do Google)**, **Equipe
R$ 89,90/mês ou R$ 899,00/ano (3–5 barbeiros, todos os recursos)**
e **Rede R$ 129,90/mês ou R$ 1.299,00/ano (6+ barbeiros, todos os
recursos, contratação por contato)**. Preço de fundador (Essencial
R$ 49,90/R$ 499,00; Equipe R$ 79,90/R$ 799,00) só enquanto
`FOUNDER_OFFER_ENDS_AT` estiver vigente no servidor, travado no
retrato contratado; cancelar perde o preço de fundador. A migração
082 está preparada e ainda não aplicada em produção: até a
aplicação com backup e aprovação explícita, assinar/trocar pela
nova tabela responde indisponível sem tocar no provedor, e cancelar,
desfazer e o webhook mensal seguem como hoje. O **teste de 14 dias grátis sem cartão** nasce na criação da barbearia, no plano Essencial; assinar durante o teste mantém a mesma janela, sem segundo teste, e somente no Essencial: assinar ou trocar para o Equipe durante o teste é recusado no servidor (`BILLING_TRIAL_ESSENCIAL_ONLY`), com a troca liberada depois da ativação. Assinar, trocar de plano/forma de pagamento e cancelar chamam
`POST /api/billing/subscription`; Pix ou cartão são escolhidos na tela, o
cartão é digitado só na fatura hospedada do Asaas (link exibido quando o
servidor retorna `invoiceUrl`) e o **CPF/CNPJ é pedido só no ato de
assinar**, enviado só ao endpoint e apagado da tela em seguida — nunca
gravado no cliente. Sem as chaves configuradas, a tentativa responde
`503 BILLING_UNAVAILABLE` e a tela avisa que a cobrança ainda não está
ativada, sem cobrar nada; o teste nascido no cadastro continua valendo pelas datas gravadas.

Avisos no painel (dono e barbeiro): teste acabando (faltam até 3 dias),
pagamento pendente na tolerância de 3 dias com a data limite, e novos
agendamentos pausados quando bloqueado/cancelado — com botão para o dono
regularizar na tela de planos.

Bloqueio suave completo (migração 045): além do booking público (042), o
agendamento interno do dono (`create_owner_appointment`) e do barbeiro
(`create_barber_appointment`) recusa com `BILLING_SUBSCRIPTION_BLOCKED`
quando o estado efetivo é bloqueado/cancelado/pendente. Na tolerância
(`past_due`) agenda normalmente. O barbeiro lê
só o acesso mínimo (`get_tenant_subscription_access`: estado efetivo +
pode-agendar), sem plano/preço.

Escrita operacional pausada (migração 058): com a assinatura cancelada,
bloqueada, pendente, sem registro ou com o teste vencido além da
tolerância de 3 dias, gatilhos no banco recusam com
`BILLING_WRITE_PAUSED` editar/reagendar/reativar agendamento (inclusive
reativar cancelado para data futura), concluir atendimento e o registro
financeiro, lançar/estornar vales e pagamentos de comissão, fechar ou
reabrir o mês e criar/editar/excluir barbeiros, serviços e horários
(jornada, folgas, horário de funcionamento e passo da agenda). Vale
para RPC e para escrita direta autorizada por RLS. A leitura não muda:
agenda, financeiro e cadastros continuam visíveis. Cancelar ou marcar
falta sem alterar outro campo, e salvar a aparência sem mudar horários,
continuam permitidos; servidor (`service_role`: cobrança, suporte e
exclusão de conta) não pausa. Parceira fundadora (ativa sem período),
teste válido e tolerância escrevem normalmente. A tela mostra mensagem
específica de assinatura pausada e o fechamento mensal recusado não
degrada para gravação só no aparelho.

Troca de plano e cancelamento (migração 059): em ciclo pago vigente, subir do Essencial para o Equipe agenda a troca no banco e gera cobrança avulsa da diferença proporcional ao tempo restante do ciclo (diferença de preço × tempo restante ÷ duração do ciclo, arredondada ao centavo, com vencimento no fim do ciclo). O plano maior e o teto de 5 barbeiros só valem depois da confirmação do pagamento dessa cobrança no webhook, identificada pela cobrança gravada; valor abaixo do calculado não libera, repetir a troca devolve a mesma fatura sem segunda cobrança, gerar a cobrança avulsa reserva a barbearia no banco antes de falar com o provedor (migração 061; tentativa simultânea é recusada sem segunda cobrança e ligar uma segunda cobrança não sobrescreve a já ligada), e voltar ao plano atual exclui a cobrança avulsa e desfaz a pendência. Confirmado o pagamento, o valor da recorrência passa ao plano maior para a renovação seguinte, incluindo a fatura de renovação já emitida e ainda pendente (`updatePendingPayments: true` na atualização da assinatura, migração 074; sem isso o provedor só afetaria as cobranças futuras). O mesmo vale para o downgrade agendado, para repetir o downgrade e para desfazê-lo: a fatura pendente já emitida passa ao valor novo. Troca só de forma de pagamento, sem mudança de valor, não usa a opção. Descer do Equipe para o Essencial fica agendado para a renovação: o plano atual e o teto de 5 valem até o fim do ciclo já pago, a renovação cobra o preço do plano menor gravado no agendamento, nenhum crédito é gerado e agendar exige equipe com até 2 barbeiros ativos; escolher o Equipe de novo desfaz o agendamento e restaura o valor da renovação. Troca fora de ciclo pago vigente (teste, aguardando pagamento, tolerância ou bloqueio) é recusada; no teste continua valendo só o Essencial.

Upgrade com diferença abaixo do mínimo do provedor (migração 076): se a diferença proporcional calculada ficar abaixo de R$ 5,00, mínimo de cobrança do Asaas, nenhuma cobrança avulsa é criada. A troca fica agendada para a renovação (`upgrade_renewal`), a tela de planos do dono avisa que não há cobrança extra agora e que o plano atual vale até a renovação, o valor da recorrência e da fatura de renovação já emitida passam ao plano novo (`updatePendingPayments: true`) e, confirmado o pagamento da renovação pelo valor do plano maior, o webhook promove o plano e o retrato de preço gravado no agendamento. Repetir o pedido mantém o agendamento; escolher o plano atual desfaz e restaura o valor da renovação. Diferença de R$ 5,00 ou mais segue a cobrança proporcional descrita acima. Antes da migração, o código publicado responde indisponível nesse caso, sem cobrar abaixo do mínimo e sem sucesso falso.

Cancelar em teste ou com período pago agenda o cancelamento no banco para o fim do teste/período e só depois encerra a recorrência no provedor, para o evento `SUBSCRIPTION_DELETED` não antecipar o fim do acesso já pago. O acesso segue normal até a data efetiva; depois há tolerância de 3 dias e então o bloqueio suave de agendamento e escrita (migração 058), com os dados guardados por 30 dias após a data efetiva. Sem período restante (aguardando pagamento, bloqueada ou pausada), o cancelamento é imediato. Desfazer o cancelamento antes da data efetiva reserva a barbearia no banco (migração 061; tentativa simultânea é recusada sem recriar uma segunda recorrência) e recria a recorrência com a próxima cobrança nessa data (no teste sem provedor, só limpa o agendamento); depois da data efetiva, assinar de novo segue o fluxo normal sem novo teste. O encerramento da recorrência no provedor é confirmado e gravado (`provider_canceled_at`, migração 074): cancelar de novo já cancelado, reassinar ou desfazer o cancelamento sem essa confirmação encerram a recorrência antiga antes de criar outra (exclusão já feita responde 404 e conta como encerrada), e falha nesse encerramento aborta a operação sem criar segunda recorrência, com pendência registrada. Com a confirmação gravada, os fluxos seguem como antes. Antes da migração 059, trocar de plano ou cancelar responde indisponível sem tocar no provedor, em vez de aplicar a regra antiga; antes da migração 061, desfazer o cancelamento com provedor e gerar a cobrança da diferença também respondem indisponível sem tocar no provedor.

Preço contratado por assinatura (migração 075): cada assinatura guarda o retrato do preço contratado (`contracted_price_cents`) e, durante troca agendada, o do plano alvo (`pending_plan_price_cents`). Mudar o preço público em `commercial_plans` vale só para contratos e trocas novos — a página pública e a tela de planos de quem ainda não assinou mostram o preço vigente, enquanto renovação, conferência de valor do webhook, diferença proporcional (calculada sobre o contratado), troca só de forma de pagamento, repetir ou desfazer troca agendada, desfazer o cancelamento e o cartão do plano atual na tela do dono seguem o retrato. Upgrade pago e virada de downgrade promovem o retrato pendente a contratado. Assinatura nova no provedor grava o preço vigente do plano; a mesma recorrência preserva o retrato. Parceira fundadora segue sem cobrança e sem retrato. Não há reajuste automático de preço já contratado: reajustar é decisão comercial explícita do responsável, com comunicação e aceite fora deste fluxo, nunca efeito colateral de mudar o preço público. Antes da migração, o código publicado lê o contexto sem os campos novos e usa o preço vigente do plano, como antes.

Limite de barbeiros por plano: a tela de catálogo mostra a contagem
(ex.: "2 de 2 barbeiros ativos no plano Essencial"), desabilita adicionar/
reativar no limite com mensagem de upgrade para o Equipe, e o banco
recusa cadastrar/reativar acima do limite com
`BILLING_BARBER_LIMIT_EXCEEDED`. Parceira fundadora e plano legado sem limite não têm trava, e editar barbeiro já ativo nunca trava.

## Diagnóstico: saúde da cobrança e webhook (etapa 4)

### `GET /api/billing/health`

Endpoint somente de servidor, consultado pela tela **Gestão → Plano** com
a sessão do dono. Sem sessão válida responde `401` e não mostra dado
nenhum de configuração. Para o dono autenticado, responde só booleanos —
valor de chave ou token nunca aparece:

| Campo | Significado |
| --- | --- |
| `ready` | Cobrança pronta: chave válida + token do webhook + RPC respondendo |
| `asaasApiKeyConfigured` | `ASAAS_API_KEY` existe na Vercel |
| `asaasWebhookTokenConfigured` | `ASAAS_WEBHOOK_TOKEN` existe na Vercel |
| `asaasEnvConfigured` / `asaasEnvValid` | `ASAAS_ENV` existe / é `sandbox` ou `production` |
| `environment` | Ambiente efetivo (`sandbox` é o padrão quando `ASAAS_ENV` falta; `null` se inválido) |
| `supabaseServerConfigured` | `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` existem no servidor |
| `billingRpcResponding` | A RPC `billing_owner_context` respondeu (migrações 043–045 aplicadas) |

HTTP `200` quando `ready` é verdadeiro e `503` quando falta configuração,
com o mesmo corpo nos dois casos. Na tela de planos, `ready` falso vira o
alerta humano "A cobrança ainda não está ativada por completo nesta
barbearia… Nada foi cobrado e a agenda segue funcionando normalmente",
dizendo em linguagem simples o que falta (chave de cobrança, confirmação
automática de pagamento, ambiente válido ou ligação com o banco), sem
nome de variável nem valor de segredo.

### Se o pagamento não confirma (webhook não chega ou não aplica)

Confira nesta ordem, sem colar chave/token em chat, print ou GitHub:

1. **Saúde primeiro:** abra Gestão → Plano. Se aparecer o alerta de
   cobrança não ativada, falta configuração no servidor: confira na
   Vercel (Settings → Environment Variables, Production) que
   `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` e `ASAAS_ENV` existem **sem**
   prefixo `VITE_`, e faça um novo deploy depois de qualquer troca —
   variável nova só vale no deploy seguinte.
2. **Ambiente certo:** `environment` precisa bater com a conta onde a
   assinatura foi criada. Chave de sandbox (`$aact_hmlg_...`) com
   `ASAAS_ENV=production` (ou o contrário) faz o Asaas recusar as
   chamadas e o webhook nunca confirmar nada.
3. **Webhook no painel do Asaas** (mesmo ambiente da chave):
   Integrações → Webhooks → o webhook precisa estar **habilitado**, com
   URL `https://SEU-DOMINIO/api/billing/webhook`, API versão 3, envio
   sequencial e os eventos `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`,
   `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED`,
   `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_IN_PROGRESS`,
   `PAYMENT_RECEIVED_IN_CASH_UNDONE`, `PAYMENT_CHARGEBACK_REQUESTED`,
   `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`,
   `SUBSCRIPTION_DELETED` e `SUBSCRIPTION_INACTIVATED` marcados (estorno
   e chargeback tratados desde a migração 063; marcar no painel é
   configuração da conta).
4. **Token igual dos dois lados:** o token gerado no webhook do Asaas é o
   mesmo valor colado em `ASAAS_WEBHOOK_TOKEN` na Vercel. Token trocado
   ou de outro ambiente = webhook responde `401` e nada é aplicado.
   Sem token configurado na Vercel, responde `503` (fail-closed).
   Em dúvida, gere um token novo no Asaas, cole na Vercel e faça deploy.
5. **Logs de envio do Asaas:** no painel, abra o histórico do webhook e
   veja o status de cada entrega. `200` = recebido (evento repetido é
   ignorado por idempotência, sem mudar nada de novo); `401` = token
   errado (passo 4); `503` = nosso servidor/banco indisponível naquele
   momento — o Asaas tenta de novo sozinho; se persistir, confira
   `billingRpcResponding` e se as migrações 043–045 estão aplicadas.
6. **Assinatura correspondente:** o evento só aplica se existir assinatura
   nossa com o mesmo id do Asaas. Sem assinatura correspondente, ele fica
   **pendente** no banco (com alerta `BILLING_WEBHOOK_UNMATCHED` nos logs da
   Vercel) e reprocessa no reenvio ou quando a assinatura for gravada —
   não libera barbearia nenhuma sozinho. Assinatura criada fora do painel
   (direto no Asaas) fica pendente para sempre: assine sempre pela tela de
   planos. Para conferir pendentes, no SQL Editor do Supabase:
   `select event_id, event_type, attempts, last_seen_at from public.billing_webhook_events where result in ('pending_unknown_subscription','ignored_unknown_subscription') order by processed_at;`
7. **Depois de corrigir:** no Asaas, reenvie o evento pelo histórico do
   webhook (ou aguarde a próxima tentativa) e confira na tela de planos
   o estado virar ativo/tolerância conforme o evento. Reenvio repetido
   não cobra nem aplica duas vezes.

## Livro de cobranças e reconciliação

A migração 054, aplicada em produção em 2026-12-21 com backup prévio, cria `billing_charges`: uma linha por cobrança do provedor, com valor bruto, líquido e taxa somente quando o Asaas informa (`value`/`netValue`), status, vencimento, data de pagamento e estorno. A barbearia é derivada da assinatura gravada ou, na cobrança avulsa da diferença proporcional, da cobrança gravada no agendamento (migração 073); o corpo do webhook nunca escolhe o tenant. Cobrança que a RPC não localiza não é tratada como gravada: gera pendência de reconciliação. A gravação é idempotente por cobrança e por evento, evento fora de ordem não regride o estado (recebida não volta a pendente; estorno após o recebimento é aceito) e a leitura do histórico na API do provedor reconcilia o livro. Escrita somente do servidor (`service_role`); leitura direta do cliente é negada e o resumo é restrito ao Super Admin. Cobranças anteriores entram pela reconciliação com o histórico do provedor. O resumo separa recebido, confirmado, pendente, vencido, taxas e estornos; lucro efetivo continua dependendo das despesas da plataforma, que não vivem neste livro.

## Pendências de reconciliação (migrações 063 e 074)

Divergência de valor, pagamento sem valor, falha ao gravar no livro de cobranças, falha ao atualizar a recorrência após o upgrade proporcional, estorno, chargeback e limpeza de órfão no provedor que falhou (encerrar recorrência ou excluir cobrança avulsa, tipo `provider_orphan` da migração 074, idempotente pelo id do provedor) geram linha em `billing_reconciliation_pending`, idempotente por tipo e evento, com a barbearia derivada da assinatura gravada e sem dado pessoal. A contagem de pendências abertas entra no resumo do livro do Super Admin (`reconciliation_pending_count`). Falha ao gravar no livro com pendência registrada responde `200`; se nem a pendência grava, o webhook responde `503` para o provedor reenviar. Para conferir as pendências abertas no SQL Editor do Supabase: `select kind, event_id, asaas_payment_id, asaas_subscription_id, expected_cents, received_cents, attempts, created_at from public.billing_reconciliation_pending where status = 'pending' order by created_at;` Depois de reconciliar manualmente, marque a linha como resolvida no banco; pendência de atualização de recorrência do upgrade é resolvida automaticamente quando o reenvio do provedor conclui a atualização, e a de órfão quando a limpeza repetida conclui.

## Validação de cobrança real de baixo valor (migrações 071–072)

Validação concluída em 31/12/2026: uma assinatura interna de R$ 5,00
(valor mínimo do provedor) provou a cobrança real de ponta a ponta pelo
fluxo normal — checkout, fatura Pix, webhook, ativação e livro de
cobranças (bruto R$ 5,00, taxa R$ 0,99, líquido R$ 4,01). Em seguida a
assinatura foi cancelada na tela de planos, a variável temporária do
servidor foi apagada e a migração 072 restaurou a barbearia para
`founding_partner`, desativou o plano interno (preço nulo, não
vendável) e retirou a exceção de saída de fundadora da reserva e da
gravação. O código temporário foi removido no mesmo PR da migração
072. O histórico da cobrança permanece no livro de cobranças como
prova; nenhum plano interno continua vendável e os preços públicos não
mudaram.
