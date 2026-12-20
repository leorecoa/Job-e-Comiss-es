# Deployment

## Ambiente

O app e uma SPA Vite publicada na Vercel.

Em producao, o app depende de Supabase configurado. Sem Supabase, o comportamento esperado e fail-closed: nenhuma operacao real deve usar `localStorage` como banco operacional.

## Variaveis

Configure no ambiente de deploy:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Regras:

- `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` precisam apontar para o projeto Supabase correto.
- producao nao deve depender de fallback local;
- fallback em `localStorage` existe apenas para desenvolvimento ou demonstracao local sem Supabase;
- nunca commite `.env`.

## Supabase

### Confirmacao de email do owner

Configure manualmente em **Supabase Dashboard > Authentication > URL Configuration**:

```text
Site URL:
https://job-e-comiss-es.vercel.app

Redirect URLs:
https://job-e-comiss-es.vercel.app/auth/callback
https://job-e-comiss-es.vercel.app/auth/reset-password
http://localhost:4173/auth/callback
http://localhost:4173/auth/reset-password
```

O cadastro envia `emailRedirectTo` para `/auth/callback` na origem atual. O "Esqueci minha senha" envia `resetPasswordForEmail` com redirect para `/auth/reset-password` na origem atual, onde a pessoa define a nova senha; sem essa URL na lista acima, o link do e-mail cai na Site URL e a recuperação não funciona. O cliente usa fluxo implicit e processa a sessao antes de encaminhar o owner para onboarding ou painel. O rewrite SPA existente em `vercel.json` atende refresh direto nessa rota.

Para testar Preview, adicione somente a URL exata do deploy Preview sob o dominio controlado da Vercel. Nao use wildcard amplo. A configuracao do Dashboard e um gate manual e nao e executada por esta alteracao.

O estado atual do app depende de schema, RLS tenant-aware, RPC pública de disponibilidade, índice contra slot duplicado, RPCs de convites de equipe e das tabelas/RPCs de cobrança (`commercial_plans`, `tenant_subscriptions`, migrações 043–046) e dos módulos das migrações 047–050 (Super Admin, suporte, convite por e-mail, fila de mensagens e fechamento mensal). A ativação da cobrança Asaas (variáveis somente de servidor na Vercel e webhook) está em [billing-asaas.md](billing-asaas.md); sem as chaves, nenhuma barbearia é cobrada.

Nao aplique apenas um SQL isolado em ambiente novo. Aplique e valide manualmente a sequencia completa.

Ordem recomendada para um projeto Supabase novo:

```txt
supabase/migrations (sequência completa 001–052, aplicada em produção; não reaplicar; em ambiente novo, revisão e aplicação remotas manuais)
```

Arquivos de estado aplicado/historico, como `docs/supabase-tenant-rls-applied.md`, `docs/supabase-barbershop-id-not-null-applied.md` e `docs/supabase-appointment-barbershop-trigger-removal-applied.md`, servem para auditoria do ambiente atual. Eles nao substituem revisao antes de aplicar SQL em outro projeto.

## Regras importantes

- Public booking usa a RPC `public.get_public_appointment_slots(uuid)` para disponibilidade.
- A view legada `public.public_appointment_slots` foi removida; a RPC e a unica interface publica de disponibilidade.
- Public booking nao deve consultar `public.appointments` completo.
- Inserts publicos em `appointments` nao devem usar `.select()` ou `.single()`.
- `appointments` contem dados sensiveis de cliente, como nome, telefone e observacoes.
- `barbershop_id` e a chave de isolamento tenant.
- Owner opera apenas a propria `barbershop_id`.
- Barber opera apenas a propria `barbershop_id` e o proprio `barber_id`.
- A RPC `public.get_public_appointment_slots(uuid)` deve ser aplicada para listar apenas slots ocupados da barbearia solicitada, sem expor dados pessoais.
- Vinculo comercial de barber exige convite e aceite explicito por `accept_team_invitation`; veja `docs/team-invitations.md`.
- O indice `appointments_unique_active_barbershop_barber_start` deve ser aplicado para bloquear corrida de agendamento duplicado ativo.

## Validacao Antes do Deploy

Execute localmente antes de promover uma alteracao:

```bash
npm run test
npm run typecheck
npm run build
npm run validate
npm run check
npm audit --audit-level=moderate
npx playwright test
```

No ambiente Vercel/Supabase, valide manualmente:

- env vars configuradas;
- deploy `Ready`;
- RLS tenant-aware aplicada;
- `public.get_public_appointment_slots(uuid)` acessivel para booking publico anonimo;
- RPC de vinculo aplicada;
- indice de slot duplicado aplicado;
- `/book/:slug` cria appointment sem public SELECT em `appointments`;
- owner ve apenas a propria barbearia;
- barber ve apenas a propria agenda.
