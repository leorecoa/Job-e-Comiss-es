# Cobrança — fundação (etapa E1)

Modelo de dados e estados da assinatura (etapa E1). A integração Asaas (checkout, webhook e tela do dono) foi ligada depois, nas etapas E2+E3 — ver [billing-asaas.md](billing-asaas.md). Migração:
`supabase/migrations/20260809004300_billing_foundation.sql` (aplicação remota
manual, como as demais).

## O que já existia e foi reaproveitado

- `commercial_plans` + `tenant_subscriptions` (035): uma assinatura atual por
  barbearia, RLS ligada sem políticas e sem CRUD direto do navegador.
- Leitor do dono `get_tenant_commercial_state()` (037) e writer administrativo
  `private.set_tenant_subscription(...)` (038/041), inalterados.
- Resolver `private.resolve_tenant_entitlements(uuid)` (040) e enforcement do
  booking público (042): a E1 só faz o resolver usar o estado efetivo novo.

## Planos aprovados

| Plano | Código | Mensal | Anual | Fundador (mensal/anual) | Barbeiros | Recursos |
| --- | --- | --- | --- | --- | --- | --- |
| Essencial | `essencial` | R$ 59,90 | R$ 599,00 | R$ 49,90 / R$ 499,00 | 1–2 | Sem fidelidade, Wallet e avaliações |
| Equipe | `equipe` | R$ 89,90 | R$ 899,00 | R$ 79,90 / R$ 799,00 | 3–5 | Todos |
| Rede | `rede` | R$ 129,90 | R$ 1.299,00 | — | 6+ | Todos, por contato |

Teste grátis de 14 dias no Essencial, sem cartão e sem os recursos
pagos (migração 082, preparada e ainda não aplicada em produção:
produção segue nas migrações 001–081 até a aplicação com backup e
aprovação explícita). Anual = 10 mensalidades, ciclo `YEARLY` no
provedor. Preço de fundador só enquanto `FOUNDER_OFFER_ENDS_AT`
(variável de servidor) estiver vigente, travado no retrato
contratado; cancelar perde o preço de fundador. Rede é contratação
por contato (`self_serve=false`), nunca pelo painel. Parceira
fundadora segue gratuita, sem limite e com todos os recursos.
Recurso fora do plano pausa o uso no servidor e na interface, sem
apagar dados de fidelidade, avaliações ou passes já salvos.

`commercial_plans` ganhou `price_cents`, `max_barbers` e `trial_days`
(anuláveis para planos legados como `founding_partner`). Plano pré-existente
divergente faz a migração falhar com `BILLING_PLAN_CONFLICT`, nunca é
sobrescrito em silêncio.

## Assinatura (`tenant_subscriptions`)

Campos novos, todos anuláveis até a E2 preencher: `grace_until`,
`canceled_at`, `data_retention_until` (cancelamento + 30 dias),
`payment_method` (`pix` ou `credit_card`), `asaas_customer_id` e
`asaas_subscription_id` (únicos quando presentes, nunca expostos ao
navegador). Estados gravados ganham `past_due` e `blocked`, mantendo os
legados `pending`, `trialing`, `active`, `paused`, `canceled`.

## Estado efetivo (calculado das datas)

Fonte única no banco: `private.effective_subscription_status(...)`, espelhada
em `utils/subscription.ts` para a interface. Fronteiras `[início, fim)`:

| Situação | Efetivo | Novos agendamentos |
| --- | --- | --- |
| Parceira fundadora (`founding_partner`/`active` sem período) | `active` | Sim, sem cobrança nem limite |
| Sem assinatura (`unassigned`) | `unassigned` | Não — anomalia após a migração 056; teto de barbeiros do Essencial |
| Teste dentro da janela | `trial` | Sim |
| Ativo dentro do período | `active` | Sim |
| Vencido (teste ou período) há até 3 dias | `past_due` (tolerância) | Sim |
| Vencido além da tolerância, `blocked` ou `paused` | `blocked` | Não — agenda visível, sem novos até pagar |
| Aguardando ativação/teste futuro | `pending` | Não |
| Cancelado | `canceled` | Não — dados mantidos por 30 dias |

Pagou = status volta a `active` com novo `current_period_ends_at` e libera na
hora, sem transição gravada por relógio. `grace_until` gravado manda sobre o
cálculo padrão (vencimento + 72h).

## Teste no cadastro e parceiras fundadoras (migração 056)

Barbearia nova nasce em teste de 14 dias no plano Essencial, criado na mesma
transação da barbearia, sem cartão e sem assinatura no provedor; o limite de
2 barbeiros vale desde o cadastro. Assinar durante o teste converte a mesma
janela, sem segundo teste; teste vencido assina com cobrança imediata.

As barbearias existentes até o corte da decisão comercial de 2026-12-26 são
parceiras fundadoras explícitas (`founding_partner`/`active` sem período, sem
limite e sem cobrança), nunca gratuidade por ausência de assinatura. Ausência
de linha após a migração 056 é anomalia operacional, não acesso gratuito.

## Reserva da assinatura e ausência sem acesso livre (migração 057)

Assinar reserva a barbearia em `billing_subscribe_reservations` (uma linha
por barbearia, expiração de 15 minutos) pela RPC
`billing_reserve_subscription`, antes de qualquer chamada ao provedor:
tentativa simultânea é recusada com `BILLING_SUBSCRIPTION_IN_PROGRESS` sem
criar uma segunda assinatura cobrando. Falha libera a reserva
(`billing_release_subscription_reservation`) e a gravação da assinatura a
apaga na mesma transação. Antes da migração, assinar responde indisponível
sem tocar no provedor.

Sem linha de assinatura (`unassigned`), o resolvedor nega agendamento
interno e público, os leitores negam `can_create_new_appointments` e o teto
de barbeiros é o do Essencial. `billing_upsert_subscription` recusa gravar
por cima de parceira fundadora. O webhook lê plano e preço pela RPC
`billing_subscription_plan_price`, conferindo o valor pago contra o preço
cheio do plano; sem leitura do preço esperado, o webhook responde
503 sem ativar e sem piso de outro plano.

## Leitura do dono

`public.get_tenant_subscription_state()` (RPC, dono ativo, tenant derivado de
`auth.uid()`) retorna status gravado, estado efetivo, plano/preço/limite,
fim do teste/período/tolerância, método e `can_create_new_appointments`.
No frontend: `getTenantSubscriptionState()` em
`services/tenantCommercialRepository.ts`, com validação estrita da resposta.

## Variáveis do servidor (E2, já ligadas)

Documentadas em `.env.example`, sem valores e **somente no servidor**
(Vercel), nunca com prefixo `VITE_` nem no chat: `ASAAS_API_KEY`,
`ASAAS_WEBHOOK_TOKEN`, `ASAAS_ENV` (`sandbox` ou `production`).

## O que a E2/E3 ligou (histórico da fundação)

1. Conta Asaas + chaves na Vercel (sandbox primeiro) e checkout Pix/cartão.
2. Criação da assinatura no cadastro: `trialing` por 14 dias sem cartão,
   plano conforme o tamanho da equipe; depois, assinatura recorrente Asaas
   gravando `asaas_customer_id`/`asaas_subscription_id`/`payment_method`.
3. Webhook Asaas (token validado, idempotente): pagamento aprovado →
   `active` + novo período; vencido → `past_due`/`grace_until`; cancelado →
   `canceled` + `canceled_at`/`data_retention_until` (+30 dias).
4. Tela de planos/assinatura do dono usando `getTenantSubscriptionState()`,
   avisos de tolerância/bloqueio e limite de barbeiros por plano
   (`isWithinBarberLimit`) ao cadastrar barbeiro.
5. Bloqueio suave também no agendamento interno (hoje o enforcement é só o
   booking público, via 042 + estado efetivo).

## Validação

- Unitários: `tests/unit/subscription.test.ts` (estado efetivo, fronteiras,
  limite de barbeiros) e `tests/integration/tenant-subscription-repository.test.ts`.
- pgTAP manual em banco local descartável (001–043):
  `supabase/tests/billing_foundation_test.sql`, mais os contratos comerciais
  035/037/038/039/040/041/042 atualizados para a tolerância.

