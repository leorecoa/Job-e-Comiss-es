# Privacy-safe production observability

The client optionally reports unexpected application failures through `@sentry/react`. Monitoring is disabled when `VITE_SENTRY_DSN` is empty, and a reporter failure never blocks application behavior.

## Vercel configuration

Configure these variables manually for the intended Preview and Production scopes:

```text
VITE_SENTRY_DSN=
VITE_APP_ENVIRONMENT=preview|production
```

`VITE_SENTRY_DSN` is a public client configuration value, not an administrative secret. Never add a Sentry auth token or server credential to a `VITE_` variable.

In Vercel project settings, open **Environment Variables** and enable **Automatically expose System Environment Variables**. The Vite build reads `VERCEL_GIT_COMMIT_SHA` directly from the build process and exposes only that SHA as the Sentry release. It also reads `VERCEL_ENV` as an environment fallback. If the SHA is unavailable, events use the safe technical fallback `job-e-comissoes@unversioned`; no branch, author or deployment URL is exposed.

## Privacy controls

- Automatic PII collection is disabled.
- Session Replay, tracing and profiling are not enabled.
- Request bodies, headers, cookies, query strings, users, breadcrumbs and arbitrary contexts are discarded.
- The loyalty-stamps link token is a credential and is never reported: the route tag for the public stamps page is sent only as `/selos/:token` (with or without query string or trailing slash), and the token is masked wherever it could appear in tags, text or stack frames. The public booking route keeps reporting only `/book/:tenant`, and UUID-shaped identifiers keep reporting as `:id`.
- Raw exception messages are replaced before transmission; stack structure is retained for diagnosis.
- React Error Boundary failures include only component names validated as identifiers, capped in count and length, as the `component` tag and `component_stack` extra. Props, paths and free text from the raw component stack are discarded, and sanitization revalidates the names before transmission. Production minification renames component functions, so screens carry a stable display name (lazy screens through a named wrapper, direct route screens by declaration) and the `component` tag skips generic entries and short minified names, naming the screen instead of a minified identifier.
- No Supabase payload, localStorage or sessionStorage content is reported.
- Correlation IDs are random per error and are not tied to user identity.
- Expected public booking outcomes are not reported as exceptions.
- Expected authentication outcomes are not reported as exceptions: invalid credentials, pending confirmation, input validation and attempt rate limits are handled in the interface. Authentication server failures (5xx) and network failures are still reported.
- In-app browser navigation-logger noise is dropped before transmission: when the injected `iabjs://navigation_performance_logger` script throws, the real stack carries the bundle frame where the listener was registered at its base and only injected-script frames above it, up to the throwing frame. That event is environment noise, not an application defect. If any frame from the injected script upward belongs to the application, the error was thrown by the product and the event is still reported.

Review Sentry project retention before enabling Production. Keep the minimum retention needed for incident response and periodically audit sampled events against this privacy contract.

## Preview validation

After configuring a Preview deployment, trigger one controlled synthetic Error Boundary failure in Preview only and confirm that the event contains operation, sanitized route, environment, release and correlation ID without personal data. Remove the trigger before merge. Do not deliberately generate errors in Production without an approved incident or rollout review.
