# Hardening da credencial `service_role` (etapa 7)

Auditoria feita em 18/12/2026 sobre a `main` em `300c6f6` (PR #303),
antes de qualquer mudança. **Nada aqui foi aplicado em produção** e
nenhuma migration foi criada: a proposta de SQL fica em
`docs/proposals/PROPOSTA-NAO-APLICAR-revoke-service-role-appointments-insert.sql`,
fora de `supabase/migrations/`, para nenhum `db push` executá-la por
acidente.

## Resumo

- A credencial `service_role` só é lida em dois arquivos de servidor:
  `api/public-booking/_shared.ts` e `api/billing/_shared.ts`. Ela nunca
  aparece no frontend nem com prefixo `VITE_`.
- **Nenhum endpoint faz INSERT direto em `appointments`.** A criação
  pública passa pela RPC `create_public_appointment` e a interna pelas
  RPCs `create_owner_appointment` / `create_barber_appointment`, todas
  `security definer` com validações, locks e (na pública) entitlement
  comercial. Isso confirma o registro em
  `docs/commercial-access-policy.md` ("Remaining boundaries").
- O risco residual é o **grant direto**: a baseline (migration
  `20260809000300`) concede `grant all on table public.appointments to
  service_role`. Como `service_role` ignora RLS, quem tiver a chave pode
  inserir direto via PostgREST, pulando validações, locks de
  disponibilidade e o bloqueio comercial. É um bypass administrativo,
  não o canal oficial — e é ele que o plano abaixo remove aos poucos.

## Por que o proxy público mantém a credencial de servidor

Revisão de 26/12/2026: as RPCs públicas (`create_public_appointment`,
disponibilidade, catálogo e horários) têm EXECUTE somente para
`service_role` de propósito. Conceder EXECUTE para `anon` tiraria o
proxy do caminho e reabriria o desvio das proteções que só ele aplica
antes da RPC: honeypot, tempo mínimo de preenchimento, validação de
telefone e Turnstile fail-closed (sem a secret, a criação pública
responde indisponível em vez de passar sem verificação). A leitura
direta de `barbershops` (página pública e prévia de compartilhamento)
usa projeção fixa de campos públicos, filtro por slug ativo e limite
de uma linha; nenhum campo interno, de outro tenant ou de cliente
entra na resposta, e a forma da resposta é validada antes de devolver
ou cachear. Trocar essa leitura por RPC estreita continua sendo a fase
C do plano abaixo; até lá, a credencial fica restrita ao servidor, sem
prefixo público, e os testes de contrato barram leitura fora dos dois
apoios allowlisted.

## Auditoria de usos (código e endpoints)

| Onde | Uso da credencial | Destino | Observação |
| --- | --- | --- | --- |
| `api/public-booking/_shared.ts` | Lê `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`; `callBookingRpc` chama `/rest/v1/rpc/<nome>` | RPCs abaixo | Único ponto de leitura no booking público |
| `api/public-booking/create.ts` | Via `callBookingRpc` | `create_public_appointment` (INSERT dentro da RPC) | Honeypot, tempo mínimo, telefone BR e Turnstile validados antes |
| `api/public-booking/availability.ts` | Via `callBookingRpc` | `get_public_availability_by_slug` | Somente leitura |
| `api/public-booking/catalog.ts` | Via `callBookingRpc` | `get_public_services_by_slug` | Somente leitura, catálogo mínimo |
| `api/public-booking/slots.ts` | Via `callBookingRpc` | `get_public_appointment_slots_by_slug` | Somente leitura, sem dados de cliente |
| `api/public-booking/barbershop.ts` | SELECT direto em `/rest/v1/barbershops` com projeção fixa de campos públicos e filtro por slug + `active` | Tabela `barbershops` | Não toca `appointments`; candidato a virar RPC/anon numa fase futura (ver plano) |
| `api/billing/_shared.ts` | Lê as credenciais; `callBillingRpc` e `authenticateOwner` (`GET /auth/v1/user` com o JWT do dono) | RPCs de cobrança | Único ponto de leitura na cobrança |
| `api/billing/subscription.ts` | Via `callBillingRpc` | `billing_owner_context`, `billing_get_plan`, `billing_reserve_subscription`, `billing_release_subscription_reservation`, `billing_upsert_subscription`, `billing_cancel_subscription` | Tenant derivado do perfil, nunca do corpo; reserva atômica antes do provedor (057) |
| `api/billing/webhook.ts` | Via `callBillingRpc` | `billing_subscription_plan_price`, `billing_apply_webhook_event`, `billing_record_charge` | Token do webhook validado antes; preço do plano por RPC (057) |
| `services/appointmentRepository.ts` (frontend, chave anon + sessão) | Sem `service_role` | RPCs `get_internal_appointments`, `create_owner_appointment`, `create_barber_appointment`, `update_owner_appointment`, disponibilidades | INSERT direto de `authenticated` já revogado pela migration `20260809003100`; `anon` também não insere |
| `scripts/test-public-booking-entitlement-concurrency.ps1` | SQL local com `set local role service_role` chamando a RPC | `create_public_appointment` | Script local de concorrência; não é INSERT direto |
| `scripts/debug-booking-payload.ts` | Apenas observa requisições no navegador | — | Não usa a credencial |

Grants relevantes no banco (baseline + migrations): `service_role` tem
`ALL` em `appointments`, `barbers`, `barbershops`, `profiles` e
`services` (migration 003) e EXECUTE nas RPCs do proxy público
(migrations 018, 020, 026) e nas RPCs de cobrança (043–045). As RPCs
internas de appointments negam EXECUTE para `service_role` de propósito
(comprovado em `supabase/tests/tenant_isolation_test.sql`).

## Teste de regressão (já nesta etapa)

`tests/security/service-role-appointments.test.ts` é estático sobre
`api/**` e falha se:

- algum endpoint voltar a acessar `appointments` direto
  (`/rest/v1/appointments`, `.from('appointments')` ou SQL
  INSERT/UPDATE/DELETE direto);
- `SUPABASE_SERVICE_ROLE_KEY` passar a ser lida fora dos dois apoios
  allowlisted (`api/public-booking/_shared.ts`,
  `api/billing/_shared.ts`) — endpoint novo precisa de revisão explícita
  para entrar na lista;
- aparecer qualquer `VITE_*SERVICE_ROLE*`;
- `api/public-booking/create.ts` deixar de criar pela RPC
  `create_public_appointment`.

## Plano de remoção gradual

Ordem pensada para nunca quebrar o booking nem a cobrança. Cada fase é
um PR/migration separado, com CI verde e, para migration, OK explícito
antes de aplicar em produção (manual, como as demais).

1. **Fase 0 — travar o presente (esta etapa).** Auditoria (este
   documento), teste de regressão estático e proposta de SQL fora da
   pasta de migrations. Nenhuma mudança de comportamento.
2. **Fase A — revogar o INSERT direto em `appointments`.** Transformar a
   proposta em migration numerada, testar no staging dedicado (etapa 5)
   com os pgTAP verdes — incluindo um caso novo provando que
   `service_role` não insere direto, mas a RPC pública continua criando
   — e só então aplicar em produção com OK do dono. As RPCs
   `security definer` não são afetadas (rodam como dono da função).
   Rollback, se algo legítimo quebrar: migration revisada separada com
   `grant insert ... to service_role`, nunca fallback automático.
3. **Fase B — inventário de suporte e revogar UPDATE/DELETE diretos.**
   Confirmar que nenhum script manual de suporte/diagnóstico escreve
   direto em `appointments`; depois revogar `update, delete` de
   `service_role` na tabela, com o mesmo rito da fase A. O SELECT
   direto é o último a sair, porque diagnóstico manual pode depender
   dele.
4. **Fase C — reduzir a superfície do proxy público.** Avaliar trocar o
   SELECT direto em `barbershops` (`api/public-booking/barbershop.ts`)
   por uma RPC `security definer` de projeção fixa executável só pelo
   proxy — ou, se a projeção pública for considerada segura, pela chave
   anon com RLS — para o proxy não precisar de leitura direta de tabela.
   Idem para `authenticateOwner`: o `apikey` de `/auth/v1/user` pode ser
   a chave anon (quem autentica é o JWT do dono), tirando a
   `service_role` desse caminho.
5. **Fase D — grants das demais tabelas.** Repetir o inventário para
   `barbers`, `barbershops`, `profiles` e `services` (hoje `ALL` para
   `service_role` na baseline) e revogar o que nenhum endpoint/RPC usa.
   Atenção: RPCs `security definer` e triggers podem depender dos
   grants do dono da função, não de `service_role` — validar no staging
   antes de cada revogação.

## O que não fazer

- Não conceder EXECUTE das RPCs públicas para `anon`/`authenticated`
  "para tirar o service_role do caminho": o proxy existe para aplicar
  honeypot, tempo mínimo, telefone, Turnstile e rate limit antes da RPC
  (migrations 011/018). Tirar o proxy reabre o bypass dessas proteções.
- Não aplicar a proposta de SQL direto em produção nem movê-la para
  `supabase/migrations/` sem o rito da fase A.
- Não usar a chave `service_role` em script novo de suporte sem registrar
  aqui o motivo e o prazo de remoção.
