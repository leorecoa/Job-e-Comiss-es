# Arquitetura

Este documento resume a estrutura atual do Job e Comissoes.

## Visao geral

O projeto e uma SPA React 19 + TypeScript + Vite para operacao de barbearias em modelo SaaS multi-tenant.

O app combina:

- booking publico por `/book/:slug`;
- painel interno para owner;
- painel interno para barber;
- catalogo de barbeiros e servicos por tenant;
- agenda de appointments;
- controle financeiro, comissões calculadas, vales persistidos por profissional com estorno auditado e desconto no saldo (migração 051 aplicada em produção em 2026-12-19), registro de pagamento efetivo de comissão por profissional e período com saldo recalculado no banco e idempotência reforçada (migrações 052 e 053 aplicadas em produção em 2026-12-20) e relatórios PDF/CSV (fechamento mensal é conferência, separada do pagamento);
- cobrança por assinatura via Asaas (Essencial R$ 49,90/mês e Equipe R$ 79,90/mês, 14 dias grátis, tolerância de 3 dias e bloqueio suave);
- Supabase Auth, Database, Storage e RLS.

## Camadas

| Camada | Responsabilidade |
| --- | --- |
| `App.tsx` | Composicao principal: roteamento, guards simples de rota e montagem das telas (teto de 400 linhas, ver CONTRIBUTING.md) |
| `src/app/` | Pontos de montagem por rota: aplicativo, pagina comercial e paginas publicas de informacao |
| `utils/clientEditing.ts` | Regras puras de edicao e exclusao de cliente |
| `components/` | Telas, modais, cards, agenda, booking publico e UI |
| `services/` | Repositories Supabase/localStorage, auth, RPCs e geracao de PDF |
| `utils/scheduling.ts` | Regras puras de appointments, slots, conflitos e validacao de booking |
| `utils.ts` | Formatacao, datas locais, CSV e regras financeiras compartilhadas |
| `types.ts` | Tipos e enums centrais |
| `api/billing/` | Endpoints somente de servidor da cobrança Asaas: assinatura do dono e webhook |
| `docs/` | Schema de referência, RLS, SQL manual, segurança e operação (índice em `docs/README.md`) |

## Persistencia

O app usa Supabase quando `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` existem.

Sem Supabase em desenvolvimento, alguns repositories podem usar fallback local em `localStorage` para demo/dev.

Em producao, o fallback local nao deve operar dados reais. O helper em `lib/supabase.ts` calcula:

- `isSupabaseConfigured`
- `isProductionWithoutSupabase`
- `shouldUseLocalFallback`

Quando producao esta sem Supabase configurado, o app deve bloquear operacoes com mensagem de configuracao indisponivel.

Repositories principais:

- `services/appointmentRepository.ts`
- `services/barberRepository.ts`
- `services/serviceRepository.ts`
- `services/barbershopRepository.ts`
- `services/authRepository.ts`
- `services/teamInvitationRepository.ts`

## Rotas

O projeto nao usa router pesado. As rotas sao detectadas por `window.location.pathname`.

- `/`: página pública para visitante sem sessão; com sessão, painel conforme o papel. A URL inicial do aplicativo Android (`/?origem=app-android`) abre direto no acesso da equipe ou no painel.
- `/cadastro`: criação de acesso; `/entrar`: acesso da equipe.
- `/book/:slug`: booking publico tenant-aware.
- `/book` e `/agendar`: entrada publica sem slug explicito; nao deve assumir tenant padrao em producao.
- `/onboarding`: criacao/configuracao inicial de barbearia para owner autenticado.
- demais rotas: painel interno owner ou barber conforme sessao.

## Supabase e seguranca

`public.barbershops` e a raiz do tenant.

Tabelas operacionais usam `barbershop_id`:

- `public.profiles`
- `public.barbers`
- `public.services`
- `public.appointments`

Roles atuais:

- `owner`
- `barber`

Regras atuais:

- owner opera somente a propria `barbershop_id`;
- barber opera somente a propria `barbershop_id` e o proprio `barber_id`;
- public booking resolve a barbearia por slug antes de listar catalogo;
- public booking lista apenas barbeiros e servicos ativos do tenant;
- public booking usa RPC `public.get_public_appointment_slots(uuid)` para disponibilidade;
- public booking nao deve ler linhas completas de `public.appointments`;
- public appointment insert nao deve solicitar retorno de linhas sensiveis;
- Vinculo comercial de barber exige convite e aceite explicito por `accept_team_invitation`; veja `docs/team-invitations.md`.

SQL manual de referencia:

```txt
supabase/migrations (sequência completa 001–055, aplicada em produção; não reaplicar; em ambiente novo, revisão e aplicação remotas manuais)
```

`docs/supabase-schema.sql` e a referencia de schema base. Ele nao deve recriar policies MVP permissivas. As policies atuais ficam em `docs/supabase-tenant-rls-plan.sql`.

## Regras financeiras

Comissoes sao calculadas em `calculateClientCommission`. Produtos nao geram comissao. Appointments concluidos geram lancamento financeiro com rastreabilidade para evitar duplicidade.

## Relatorios

- CSV e montado em `utils.ts`.
- PDF e gerado sob demanda via import dinamico de `services/pdfService.ts`.

## Cobrança e assinatura (Asaas)

A cobrança recorrente via Asaas faz parte da arquitetura atual:

- `api/billing/_asaas.ts`: cliente Asaas, somente no servidor (chave nunca vai ao navegador);
- `POST /api/billing/subscription`: assinar, trocar de plano e cancelar, com o dono autenticado e o tenant derivado do perfil — preço e limite vêm de `commercial_plans` no banco, nunca do navegador;
- `POST /api/billing/webhook`: eventos do Asaas com token validado e processamento idempotente (cada evento aplicado uma única vez);
- tabelas `commercial_plans` (planos Essencial R$ 49,90/mês até 2 barbeiros e Equipe R$ 79,90/mês até 5, com 14 dias de teste) e `tenant_subscriptions` (assinatura atual por barbearia, estados, tolerância de 3 dias via `grace_until` e retenção de 30 dias após cancelamento), além do registro de eventos do webhook;
- migrações 043 (fundação), 044 (integração Asaas e RPCs `service_role`), 045 (bloqueio suave no agendamento interno e limite de barbeiros por plano) e 046 (robustez do webhook), dentro da sequência completa 001–055 aplicada em produção (046–050 em 2026-12-18, 051 em 2026-12-19 e 052–053 em 2026-12-20 e 054–055 em 2026-12-21);
- tela de planos do dono e avisos de teste/tolerância/bloqueio no painel; barbearia sem assinatura segue no grandfather (`unassigned`), sem cobrança nem bloqueio;
- sem as chaves configuradas na Vercel, os endpoints respondem indisponível e nada é cobrado.

Detalhes de fluxo, segurança e ativação: [billing-asaas.md](billing-asaas.md) e [billing-foundation.md](billing-foundation.md).

## Limites arquiteturais atuais

- `App.tsx` voltou a ser composicao (399 linhas): telas de rota, visao diaria, gestao, relatorios e modais vivem em componentes proprios; arquivos acima do teto de 400 linhas sao listados por `npm run check:sizes`.
- Os SQLs sao aplicados manualmente via docs, nao por migrations automatizadas.
- CAPTCHA (Turnstile) ativo no booking público e rate limit em camadas (banco e regra de WAF documentada); observabilidade externa depende de DSN configurado.
