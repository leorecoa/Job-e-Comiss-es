# Endurecimento da credencial `service_role`

Auditoria feita em 18/12/2026 sobre a `main` em `300c6f6` (PR #303) e
revisada em 31/12/2026 com inventário novo dos endpoints. A fase de
revogar a escrita direta virou a migração numerada
`20260809007700_service_role_read_only_tables.sql`, provada no portão
pgTAP da CI (PostgreSQL descartável, todas as migrações e testes SQL).
**A migração 077 ainda não foi aplicada em produção**: aplicar somente
com backup antes e aprovação explícita do responsável, como as demais.
A proposta original em
`docs/proposals/PROPOSTA-NAO-APLICAR-revoke-service-role-appointments-insert.sql`
fica como registro histórico substituído.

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
- O risco residual era o **grant direto**: a baseline (migração
  `20260809000300`) e os privilégios padrão concediam `ALL` a
  `service_role` nas tabelas. Como `service_role` ignora RLS, quem
  tivesse a chave podia escrever direto via PostgREST, pulando
  validações, locks de disponibilidade, entitlement comercial e
  isolamento entre barbearias. A migração 077 revoga toda concessão de
  escrita direta de `service_role` em tabelas, visões e sequências dos
  schemas `public` e `private` (inclusive por coluna), revoga
  `CREATE` no schema `public` e faz tabela/sequência nova nascer
  somente leitura para a credencial. `SELECT` direto e `EXECUTE` das
  RPCs do servidor permanecem; reduzir o `SELECT` é a fase seguinte.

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
| `api/public-booking/_barbershop.ts`, `_barbers.ts`, `_share.ts`, `_confirmation-email.ts` | SELECT direto com projeção fixa e filtro de tenant | Tabelas `barbershops`, `barbers`, `services` | Somente leitura; candidato a virar RPC estreita numa fase futura (ver plano) |
| `api/public-booking/_loyaltyWalletSync.ts` | SELECT direto de cartão/programa para sincronizar a carteira; escrita só pela RPC de selos e pela API da Google Wallet | Tabelas `loyalty_cards`, `loyalty_programs`, `barbershops` | Somente leitura no banco |
| `api/billing/_shared.ts` | Lê as credenciais; `callBillingRpc` e `authenticateOwner` (`GET /auth/v1/user` com o JWT do dono) | RPCs de cobrança | Único ponto de leitura na cobrança |
| `api/billing/subscription.ts` | Via `callBillingRpc` | `billing_owner_context`, `billing_get_plan`, `billing_reserve_subscription`, `billing_release_subscription_reservation`, `billing_upsert_subscription`, `billing_cancel_subscription` | Tenant derivado do perfil, nunca do corpo; reserva atômica antes do provedor (057) |
| `api/billing/webhook.ts` | Via `callBillingRpc` | `billing_subscription_plan_price`, `billing_apply_webhook_event`, `billing_record_charge` | Token do webhook validado antes; preço do plano por RPC (057) |
| `services/appointmentRepository.ts` (frontend, chave anon + sessão) | Sem `service_role` | RPCs `get_internal_appointments`, `create_owner_appointment`, `create_barber_appointment`, `update_owner_appointment`, disponibilidades | INSERT direto de `authenticated` já revogado pela migration `20260809003100`; `anon` também não insere |
| `scripts/test-public-booking-entitlement-concurrency.ps1` | SQL local com `set local role service_role` chamando a RPC | `create_public_appointment` | Script local de concorrência; não é INSERT direto |
| `scripts/debug-booking-payload.ts` | Apenas observa requisições no navegador | — | Não usa a credencial |

Grants relevantes no banco (baseline + migrações): antes da 077,
`service_role` tinha `ALL` em `appointments`, `barbers`,
`barbershops`, `profiles` e `services` (migração 003), em
`barber_working_hours`/`barber_time_off` (024), `financial_records`
(012), `barber_advances` (051), `commission_payments` (052) e nas
tabelas novas pelos privilégios padrão da plataforma (a migração 060
restringiu anon/authenticated/PUBLIC, mantendo `service_role`).
EXECUTE nas RPCs do proxy público, de cobrança, de selos, de convites
e de suporte continua como está. As RPCs internas de appointments
negam EXECUTE para `service_role` de propósito (comprovado em
`supabase/tests/tenant_isolation_test.sql`). Depois da 077, resta para
`service_role` somente `SELECT` nas tabelas e `EXECUTE` nessas RPCs.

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

Ordem pensada para nunca quebrar o agendamento nem a cobrança. Cada
fase é um PR/migração separado, com CI verde e, para migração,
aprovação explícita antes de aplicar em produção (manual, como as
demais). Não há staging dedicado; a prova é o portão pgTAP da CI em
PostgreSQL descartável, que aplica todas as migrações e roda todos os
testes SQL a cada PR.

1. **Fase 0 — travar o presente (concluída).** Auditoria (este
   documento), teste de regressão estático
   (`tests/security/service-role-appointments.test.ts`) e proposta de
   SQL fora da pasta de migrações. Nenhuma mudança de comportamento.
2. **Fases A, B e D (escrita) — revogar toda escrita direta
   (migração 077, preparada, aguardando aplicação em produção).** O
   inventário de 31/12/2026 confirmou que nenhum endpoint nem script
   versionado escreve direto em tabela com `service_role`, então a
   revogação cobre de uma vez `INSERT`, `UPDATE`, `DELETE`,
   `TRUNCATE`, `REFERENCES` e `TRIGGER` em todas as tabelas/visões de
   `public` e `private`, sequências e `CREATE` no schema `public`,
   com privilégio padrão somente leitura para objeto novo. O teste
   `supabase/tests/service_role_hardening_test.sql` prova no portão da
   CI que a escrita direta é recusada (`42501`), que as leituras
   diretas do servidor continuam e que a RPC pública continua
   criando a reserva. Sem mudança de código: o sistema publicado já
   funciona assim antes e depois da migração. Rollback, se algo
   legítimo quebrar: migração revisada separada concedendo de volta
   só o privilégio necessário na tabela necessária, nunca fallback
   automático.
3. **Fase C — reduzir a superfície do proxy público (restante).**
   Trocar os SELECTs diretos (`barbershops`, `barbers`, `services`,
   `loyalty_cards`, `loyalty_programs`) por RPCs `security definer` de
   projeção fixa executáveis só pelo servidor, para depois revogar o
   `SELECT` direto tabela a tabela. Idem para `authenticateOwner`: o
   `apikey` de `/auth/v1/user` pode ser a chave anon (quem autentica é
   o JWT do dono), tirando a `service_role` desse caminho. Os schemas
   `auth` e `storage` da plataforma ficam fora desta frente: a API de
   Auth e a exclusão de objetos do bucket de marca usam a credencial
   de servidor de propósito.

## O que não fazer

- Não conceder EXECUTE das RPCs públicas para `anon`/`authenticated`
  "para tirar o service_role do caminho": o proxy existe para aplicar
  honeypot, tempo mínimo, telefone, Turnstile e rate limit antes da RPC
  (migrations 011/018). Tirar o proxy reabre o bypass dessas proteções.
- Não aplicar a migração 077 em produção sem backup antes e aprovação
  explícita, nem reaplicar a proposta histórica substituída.
- Não usar a chave `service_role` em script novo de suporte sem registrar
  aqui o motivo e o prazo de remoção.
