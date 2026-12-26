# Security Model

## Overview

Job e Comissoes is a multi-tenant SaaS application for barbershops.

Each barbershop is treated as an independent tenant identified by `barbershop_id`.

The public booking flow resolves the tenant by slug through routes such as:

```txt
/book/:slug
```

The application must not assume a global default tenant for operational actions.

## Supabase reference files

For a new Supabase environment, treat these files as the reviewed reference set:

```txt
supabase/migrations (sequência completa 001–055, aplicada em produção; 046–050 aplicadas em 2026-12-18, 051 em 2026-12-19 e 052–053 em 2026-12-20 e 054–055 em 2026-12-21, ver docs/checklist-producao.md)
```

`docs/supabase-schema.sql` is the base schema reference. It must not be used as a shortcut to create broad MVP policies. Tenant-aware RLS belongs in `docs/supabase-tenant-rls-plan.sql`.

SQL files in `docs/` are applied manually in Supabase after review. The app does not apply schema, RLS, indexes or RPCs automatically.

## Multi-tenant model

`public.barbershops` is the root tenant entity.

Operational data is scoped to a tenant through `barbershop_id`:

- `public.barbers`
- `public.services`
- `public.appointments`
- `public.profiles`

Current application rules:

- barbershop resolution happens before public booking actions
- owner flows use the authenticated profile's `barbershop_id`
- barber flows use the authenticated profile's `barbershop_id` and `barber_id`
- the app must not fall back to a global tenant
- the app must not use `Gestao Maxima` as a silent fallback tenant

## RLS and data access

Operational data security depends on Supabase RLS and policies.

The frontend is not the final authority for access control. It reduces bad requests and accidental leakage, but row access is enforced in Supabase.

Current access model:

- `owner` can operate only inside the owner's own `barbershop_id`
- `barber` can operate only inside the barber's own `barbershop_id`
- barber appointment access is further scoped by `barber_id`
- public users can read only the active data required for booking
- public users can insert a valid `scheduled` appointment for the resolved tenant

`appointments` do not have public `SELECT`.

That table contains client data such as:

- `client_name`
- `client_phone`
- `notes`

Public availability must use `public.get_public_appointment_slots(uuid)`, not full `appointments` rows and not a global slot query.

## Default privileges for new objects

Since migration 060, a new table, sequence or function created by the
migration role (`postgres`) in the `public` schema is born without grants
for `anon`, `authenticated` or `PUBLIC`. Each future migration grants
explicitly only what the new object needs, following the same pattern the
current migrations already use object by object. Existing objects keep
their current grants and `service_role` keeps its server-side default.

The public `EXECUTE` on new functions is removed at the role's global
default, because revoking it only inside the `public` schema does not
remove the built-in PostgreSQL grant. The `supabase_admin` role defaults
cannot be changed by this migration, so an object created manually by
another role still requires explicit revocation in its own migration.

The availability RPC is `security definer`, accepts a required `barbershop_id`, filters active barbershops/barbers, and returns only occupied slot fields needed by public booking.

## Public booking

The public booking flow is tenant-aware and slug-based:

```txt
/book/:slug
```

The flow resolves the barbershop first and only then loads tenant-scoped barbers, services, and occupied slots.

Current validation before insert includes:

- resolved `barbershop_id`
- active barbershop
- active barber belonging to the same `barbershop_id`
- active service belonging to the same `barbershop_id`
- valid selected slot from the generated availability list
- valid `client_name`
- valid `client_phone`
- bounded `notes`
- valid `start_at`
- valid `end_at`
- `end_at > start_at`

The public booking payload is validated in application code before calling Supabase.

Public inserts must remain insert-only:

- no `.select()`
- no `.single()`
- no public `SELECT` on `appointments`

This avoids requiring public read permission on sensitive appointment rows.

## Duplicate booking protection

Active slot conflicts are defined by:

```txt
barbershop_id + barber_id + start_at
```

Blocking statuses:

- `scheduled`
- `confirmed`
- `completed`

Non-blocking statuses:

- `cancelled`
- `no_show`

Application code performs a pre-check before insert, and the database has a partial unique index for race protection:

```txt
appointments_unique_active_barbershop_barber_start
```

Applied index definition:

```sql
create unique index if not exists appointments_unique_active_barbershop_barber_start
on public.appointments (barbershop_id, barber_id, start_at)
where status in ('scheduled', 'confirmed', 'completed');
```

This does not replace RLS. It prevents two active appointments from occupying the same barber slot in the same tenant.

## Fail-closed in production

Production must not operate without Supabase configured.

If `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing or invalid in production:

- the app must block operational actions
- the app must not use localStorage as an operational database
- the app must show a configuration-unavailable state

Local fallback is limited to development or demo contexts.

Production must not persist operational data in localStorage as a substitute for Supabase, including:

- tenant identity
- booking data
- catalog data
- profiles
- roles
- financial records

## RBAC

Current roles:

- `owner`
- `barber`

These roles help drive the UI, but role values in the frontend are not the source of truth for security.

Real authorization depends on the combination of:

- authenticated profile
- `barbershop_id`
- `barber_id` where applicable
- Supabase RLS and policies

Frontend role checks improve UX and reduce invalid actions, but they do not replace backend enforcement.

Commercial barber linking requires explicit invitation acceptance through the controlled RPC, never direct frontend profile writes. See `docs/team-invitations.md`.

## Current limits

This document does not claim absolute security.

Known limits and recommended follow-up work:

- external CAPTCHA or rate limiting can still be added for public booking abuse control
- Supabase policies should be reviewed periodically, especially before tenant or RBAC changes
- dependencies should continue to be audited regularly
- `npm audit --audit-level=moderate` remains part of the recurring project validation

For the dependency audit and merge process, see `docs/dependency-audit.md`.

## Operational checklist

Before deploying or changing tenant-sensitive behavior:

- apply manual SQL only when a reviewed doc in `docs/` explicitly requires it
- confirm Vercel environment variables for Supabase are present and valid
- run `npm audit --audit-level=moderate`
- keep `appointments` without public `SELECT`
- review RLS and policies before changing tenant, booking, or RBAC behavior
- preserve `public.get_public_appointment_slots(uuid)` as the public availability surface

## Content Security Policy (CSP) ativa

Desde a etapa 3 das pendências, o `vercel.json` envia
`Content-Security-Policy` **ativa** (enforcing) em todas as rotas — não é
mais `Content-Security-Policy-Report-Only`. A política foi montada a partir
das origens que o código realmente usa:

| Diretiva | Origens | Motivo no código |
| --- | --- | --- |
| `default-src` | `'self'` | Base fechada para o que não for listado |
| `base-uri` | `'self'` | Impede troca da base de URLs relativas |
| `object-src` | `'none'` | Sem `<object>`/`<embed>` |
| `frame-ancestors` | `'none'` | Ninguém embute o app em iframe (junto do `X-Frame-Options: DENY`) |
| `form-action` | `'self'` | Formulários só enviam para a própria origem |
| `script-src` | `'self'` + `https://challenges.cloudflare.com` | Bundle próprio e script do Turnstile no booking público (`components/PublicBookingPage.tsx`); sem `'unsafe-inline'` nem `'unsafe-eval'` |
| `style-src` | `'self' 'unsafe-inline'` + `https://fonts.googleapis.com` | CSS próprio, estilo inline do `index.html`/React e folha do Google Fonts (Fraunces + IBM Plex Sans) |
| `font-src` | `'self'` + `https://fonts.gstatic.com` | Arquivos das fontes do Google |
| `img-src` | `'self' https: data: blob:` | Imagens próprias, Storage do Supabase e logo/capa/foto por URL https, mais pré-visualização local (`data:`/`blob:`) antes e depois do upload |
| `connect-src` | `'self'`, `https://*.supabase.co`, `wss://*.supabase.co`, `https://*.ingest.sentry.io`, `https://*.ingest.us.sentry.io`, `https://challenges.cloudflare.com` | API/Auth/Storage/Realtime do Supabase, envio de erros ao Sentry (quando `VITE_SENTRY_DSN` existe) e chamadas do widget Turnstile |
| `frame-src` | `https://challenges.cloudflare.com` | Iframe do widget Turnstile — sem isso, o `default-src 'self'` bloquearia o captcha do booking |
| `worker-src` / `manifest-src` | `'self'` | Sem worker nem manifesto externos |

O que **não** entra na CSP, de propósito:

- **WhatsApp** (`wa.me`) e **fatura do Asaas** (`invoiceUrl`) são links de
  navegação que o usuário clica — não são `fetch`, script nem iframe, então
  não precisam de origem na política.
- **Asaas** é chamado só pelo servidor (`api/billing/*`); nenhuma origem
  `asaas.com` vai para o navegador além do link da fatura.
- A verificação do Turnstile (`siteverify`) também é só no servidor
  (`api/public-booking/create.ts`); o navegador só carrega o widget.

Cuidados ao mexer:

- Nova origem externa (script, fonte, API, imagem) precisa entrar na
  diretiva certa do `vercel.json` **e** no teste
  `tests/contracts/vercel-security-headers.test.ts`, que trava a política
  exata e falha se voltar a ser report-only.
- Antes de ativar o Turnstile em produção, testar no preview da Vercel o
  booking público completo (widget aparece, token gera, agendamento
  conclui), junto de login, painéis do dono/barbeiro e upload de
  logo/capa/foto — a CSP ativa bloqueia de verdade o que estiver fora da
  lista, e o console do navegador mostra a diretiva que barrou.
- `'unsafe-inline'` fica só em `style-src` (estilo inline existente);
  nunca adicionar a `script-src`.
