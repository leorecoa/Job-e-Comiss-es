# Cobrança Asaas — integração e telas do dono (etapas E2 + E3)

Assinatura recorrente via Asaas (Pix ou cartão), ligada à fundação da E1
(`docs/billing-foundation.md`). **Sem as chaves configuradas, nada muda:**
os endpoints respondem "indisponível", nenhuma barbearia é cobrada e quem
já usa continua no grandfather (`unassigned`).

## O que foi ligado

| Peça | Onde |
| --- | --- |
| Cliente Asaas (só servidor) | `api/billing/_asaas.ts` |
| Assinar / trocar plano / cancelar (dono autenticado) | `POST /api/billing/subscription` |
| Webhook do Asaas (token + idempotente) | `POST /api/billing/webhook` |
| RPCs `service_role` + registro de eventos | `supabase/migrations/20260809004400_billing_asaas_integration.sql` |
| Testes com mocks | `tests/security/billing-asaas.test.ts`, `supabase/tests/billing_asaas_integration_test.sql` |
| Tela de planos do dono + avisos | `components/OwnerBillingPanel.tsx`, `components/SubscriptionNoticeBanner.tsx` |
| Bloqueio suave interno + limite de barbeiros | `supabase/migrations/20260809004500_billing_soft_block_owner_screens.sql` |

Fluxo: o dono assina → o servidor valida a sessão Supabase e deriva a
barbearia do perfil → preço/limite/teste vêm de `commercial_plans` no banco
(Essencial R$ 49,90 até 2 barbeiros; Equipe R$ 79,90 até 5) → cria o cliente
e a assinatura no Asaas com `externalReference` = id da barbearia → primeira
cobrança só depois dos 14 dias de teste. No Pix, a cobrança chega para o
dono pagar; no cartão, ele informa o cartão na fatura hospedada do Asaas
(`invoiceUrl`) — número de cartão nunca passa pelo nosso servidor.

Webhook (token validado, cada evento aplicado uma única vez):

- `PAYMENT_CONFIRMED` / `PAYMENT_RECEIVED` → `active` + novo período mensal;
- `PAYMENT_OVERDUE` → `past_due` + tolerância de 3 dias (`grace_until`);
- `PAYMENT_DELETED` / `SUBSCRIPTION_DELETED` / `SUBSCRIPTION_INACTIVATED`
  → `canceled` + dados mantidos por 30 dias.

## Passo a passo para o Leandro (sandbox primeiro)

> Nunca cole chave ou token no chat, no GitHub ou em print. Chave vai só
> direto no painel da Vercel.

### 1. Aplicar as migrações E1 + E2 + E3 no Supabase (se ainda não aplicou)

No painel do Supabase → **SQL Editor**, rode, nessa ordem, o conteúdo de
`supabase/migrations/20260809004300_billing_foundation.sql`, depois o de
`supabase/migrations/20260809004400_billing_asaas_integration.sql` e por
fim o de `supabase/migrations/20260809004500_billing_soft_block_owner_screens.sql`.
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
   `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `SUBSCRIPTION_DELETED` e
   `SUBSCRIPTION_INACTIVATED`.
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
**Essencial R$ 49,90/mês (1–2 barbeiros)** e **Equipe R$ 79,90/mês
(3–5 barbeiros)**, com **14 dias grátis sem cartão** na primeira
assinatura. Assinar, trocar de plano/forma de pagamento e cancelar chamam
`POST /api/billing/subscription`; Pix ou cartão são escolhidos na tela, o
cartão é digitado só na fatura hospedada do Asaas (link exibido quando o
servidor retorna `invoiceUrl`) e o **CPF/CNPJ é pedido só no ato de
assinar**, enviado só ao endpoint e apagado da tela em seguida — nunca
gravado no cliente. Sem as chaves configuradas, a tentativa responde
`503 BILLING_UNAVAILABLE` e a tela avisa que a cobrança ainda não está
ativada, sem cobrar nada e sem bloquear quem já usa (grandfather).

Avisos no painel (dono e barbeiro): teste acabando (faltam até 3 dias),
pagamento pendente na tolerância de 3 dias com a data limite, e novos
agendamentos pausados quando bloqueado/cancelado — com botão para o dono
regularizar na tela de planos.

Bloqueio suave completo (migração 045): além do booking público (042), o
agendamento interno do dono (`create_owner_appointment`) e do barbeiro
(`create_barber_appointment`) recusa com `BILLING_SUBSCRIPTION_BLOCKED`
quando o estado efetivo é bloqueado/cancelado/pendente. Na tolerância
(`past_due`) agenda normalmente. A agenda continua visível e editar,
concluir ou cancelar agendamento existente não é afetado. O barbeiro lê
só o acesso mínimo (`get_tenant_subscription_access`: estado efetivo +
pode-agendar), sem plano/preço.

Limite de barbeiros por plano: a tela de catálogo mostra a contagem
(ex.: "2 de 2 barbeiros ativos no plano Essencial"), desabilita adicionar/
reativar no limite com mensagem de upgrade para o Equipe, e o banco
recusa cadastrar/reativar acima do limite com
`BILLING_BARBER_LIMIT_EXCEEDED`. Barbearia sem assinatura (grandfather) e
plano legado sem limite não têm trava, e editar barbeiro já ativo nunca
trava.
