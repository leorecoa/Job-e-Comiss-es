# Public booking via Vercel proxy

## Architecture

The browser uses only these same-origin endpoints:

- `GET /api/public-booking/barbershop?slug=<public-slug>`
- `GET /api/public-booking/catalog?slug=<public-slug>`
- `GET /api/public-booking/barbers?slug=<public-slug>`
- `GET /api/public-booking/slots?slug=<public-slug>`
- `GET /api/public-booking/availability?slug=<public-slug>&service_id=...&barber_id=...&local_date=...`
- `POST /api/public-booking/create`

Vercel Functions call narrowly scoped PostgreSQL RPCs with `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY`. These variables are server-side only, must not use
the `VITE_` prefix, and must be configured manually in Vercel Preview and
Production. Missing configuration fails closed. Payloads, phone numbers, notes,
credentials, and IP headers are neither logged nor persisted by the proxy.

The SPA rewrite remains unchanged. Vercel resolves filesystem Functions under
`api/` before applying rewrites, so API requests are not converted to
`index.html`. Creation is never cached. Successful slot responses use
`public, s-maxage=15, stale-while-revalidate=30`; errors use `no-store`.

## Hobby WAF rule

Configure uma unica regra de rate limiting manualmente no Vercel Firewall:

- Name: `public-booking-create-rate-limit`
- Request Path: exactly `/api/public-booking/create`
- Counting key: IP, managed by Vercel
- Limit: 5 requisicoes por 10 minutos
- Action: Rate Limit, returning HTTP 429
- Environments: Preview for controlled validation, then Production

The WAF does not need method matching because this path is exclusive to the
creation Function, which independently rejects every method except `POST`.
Do not configure this rule from an automated script in this rollout.

## Rollout

1. Configure the two server-side variables in Preview without exposing values.
2. Publish the proxy and frontend to Preview.
3. Confirm slots and creation use only `/api/public-booking/*`.
4. Add the single WAF rule with the Preview environment condition and start with
   observation if the dashboard supports a non-blocking validation mode.
5. Validate HTTP 429 with a small controlled request set and confirm the UI
   keeps its friendly cooldown message.
6. Apply migration 018 manually only after the proxy is healthy. Confirm `anon`
   and `authenticated` cannot execute either legacy public RPC directly.
7. Repeat secrets, deployment, WAF, and migration coordination in Production.

WAF behavior cannot be claimed as validated by unit tests. Preview validation
and the production rule publication are manual Vercel operations.

## Rollback

If the proxy fails before migration 018, roll back the deployment. If migration
018 has already been applied, keep browser roles revoked and roll back to a
known-good proxy deployment; do not silently restore direct `anon` execution.
Disable the WAF rule only when diagnosing a confirmed false positive, with an
approved change window and immediate restoration.

## Accepted residual risk

The Hobby plan supplies only one rate-limiting rule, reserved for creation.
Slots have no endpoint-specific WAF rate limit in this phase. Vercel DDoS
mitigation, same-origin proxying, minimal slot projection, and short CDN cache
reduce that read-only risk. A second slots rule may be added after a plan change
or demonstrated traffic need. The additional 20-per-hour creation rule is also
deferred. PostgreSQL still enforces tenant scope, cooldown, active-booking
limit, advisory locking, time validation, and slot conflict handling.

## Cloudflare Turnstile (Camada 2 anti-robô)

O booking público tem uma segunda camada anti-robô: o Cloudflare Turnstile
(CAPTCHA invisível na maioria dos casos). A verificação é **fail-closed**:
sem `TURNSTILE_SECRET_KEY` no servidor, a criação pública responde
indisponível (503, sem cache, com mensagem clara para tentar de novo ou
falar com a barbearia) em vez de deixar o envio passar sem verificação.
Com as chaves, o cliente resolve a verificação no formulário e o servidor
confirma o token antes de criar o agendamento; sem token válido, recusa.

### Criar as chaves (conta grátis)

1. Crie uma conta gratuita em https://dash.cloudflare.com (não precisa mover
   o domínio para a Cloudflare).
2. No menu, abra **Turnstile** e clique em **Add widget**.
3. Nome: `job-e-comissoes-booking`. Domínios: `job-e-comiss-es.vercel.app`
   (e o domínio próprio, quando existir). Modo: **Managed**.
4. Copie a **Site Key** e a **Secret Key** que a Cloudflare mostrar.
   A Secret Key é sigilosa: nunca cole em chat, código ou print.

### Configurar na Vercel

Em Project → Settings → Environment Variables, adicione nos ambientes
**Preview** e **Production**:

- `VITE_TURNSTILE_SITE_KEY` = Site Key (pública, vai para o navegador).
- `TURNSTILE_SECRET_KEY` = Secret Key (só servidor; **sem** prefixo `VITE_`).

Depois faça um novo deploy (variável `VITE_` só entra em build novo).

### Validar

1. Abra `/book/<slug>` e confirme que a caixa de verificação aparece antes
   do botão "Reservar horário".
2. Faça um agendamento de teste: deve concluir normalmente.
3. Tente enviar sem resolver a verificação: o formulário pede a confirmação.
4. Rollback: remover `TURNSTILE_SECRET_KEY` **pausa** o agendamento
   público (fail-closed); para voltar ao comportamento anterior é preciso
   reverter o deploy. Restaurar a secret e redeployar retoma o fluxo.
