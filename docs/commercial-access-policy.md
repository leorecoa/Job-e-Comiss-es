# Commercial access policy

## Status and scope

Migration 042 is the first enforcement: only `can_accept_public_booking` in
`create_public_appointment`. It reuses resolver 040 after the existing 027 locks
and operational validation, immediately before INSERT. Migrations 001-041,
owner/barber writers, reads, bootstrap and existing commitments remain unchanged.

See [tenant plan foundation](tenant-plan-foundation.md) for persisted contracts.

## Commercial state versus entitlement

Commercial state comes from `tenant_subscriptions` and represents the persisted
commercial relationship: `pending`, `trialing`, `active`, `past_due`, `blocked`,
`paused` or `canceled` (`past_due`/`blocked` added by billing foundation 043).
Only absence of a subscription for a valid, authorized tenant means `unassigned`.
Since 043 the derived condition also applies the approved soft block: an expired
trial or paid period is `past_due` (still allowed) during a 3-day grace, then
`blocked` (no new demand, agenda/history preserved) until payment. See
[billing-foundation.md](billing-foundation.md).

Entitlement is a separate derived decision about which capabilities may
execute. Reading that decision must not modify the commercial state. Commercial
permission never substitutes for operational authorization, identity checks or
tenant isolation: an operation must satisfy both when enforcement is introduced.

Reader 037, `public.get_tenant_commercial_state()`, remains literal and
informational. Do not turn it into an enforcement mechanism or change its
owner-only contract to serve public/barber writers. Writer 038 remains
administrative; owner, barber, browser and service_role gain no commercial
writing authority through this policy.

## Compatibility

Since migration 056 every barbershop has an explicit commercial state
(trial at signup or explicit founding partner), and since 057 `unassigned`
no longer preserves operational access: it denies new internal and public
appointments and carries the Essencial barber cap. It is not trialing,
active, or an implicit commercial plan; it is an operational anomaly.

Resolver errors, invalid identity, missing tenant and malformed commercial data
must not be converted to `unassigned`. A failed lookup is not proof of absence.

## Capability matrix

042 applies this matrix only to new bookings through the official public RPC.
Internal creation remains observational, not commercially blocked.
Preserved access always remains subject to the existing RBAC and tenant scope.

| Persisted state / condition | Derived meaning | Policy (public creation enforced in 042) |
| --- | --- | --- |
| No subscription | `unassigned` | Deny new demand (057); Essencial barber cap; anomaly after 056. |
| `pending` | Pending relationship | Do not initiate new demand; preserve reads, history and existing commitments. |
| `trialing`, start <= now < end | Valid trial | Permit new demand during `[trial_started_at, trial_ends_at)`. |
| `trialing`, now < start | `trial_not_started` | No new public booking through the official RPC. |
| `trialing`, now >= end | `trial_expired` | No new public booking through the official RPC. |
| `active` | Active relationship | Permit commercially approved capabilities; this is not proof of payment. |
| `paused` | Paused relationship | Suspend new demand; preserve administration, history and existing commitments. |
| `canceled` | Ended relationship | Accept no new demand; preserve data and existing commitments. |

## New demand and capability boundaries

The capabilities are `can_create_internal_appointment` and
`can_accept_public_booking`. Both are true only for `trial_valid`, `active`
and `past_due` (grace); both are false for `unassigned` and every other
condition in the matrix (057). True does
not authorize RBAC/tenant access; false blocks only the official public writer.

Suspending appointment creation does not automatically restrict team management,
catalog, settings, reports, history or financial operations. Each capability
requires its own approved policy. Editing, rescheduling, canceling or completing
an existing appointment must not silently be classified as new demand. Specify
their boundaries separately while preserving existing commitments and financial
integrity. Reactivation `cancelled/no_show -> scheduled/confirmed` is future
internal new demand. Its enforcement is deferred; owner update is unchanged.

## Trial and trusted time

040 captures `pg_catalog.clock_timestamp()` exactly once per evaluation, returns
it as `evaluated_at`, and uses it for every temporal comparison. No external
clock is accepted. The interval includes the start and excludes the end. At exactly
`trial_ends_at`, derive `trial_expired`; before the start derive
`trial_not_started`. These are derived conditions, not persisted statuses.

Never automatically persist `expired`, change `trialing` to `paused`/`canceled`,
charge, renew or globally block merely because time elapsed. The Founding Partner pilot
remains exactly 720 elapsed hours; writer 038 remains generic. A past
`current_period_end` (stored as `current_period_ends_at`) does not invalidate
`active` without a separately approved policy.

## Public booking

Public presentation and existing appointments remain available. Restrictive
commercial conditions now deny NEW bookings via `create_public_appointment`.

External unavailability must not reveal debt, plan or commercial situation.
A prior availability response is neither a reservation nor authorization to
create an appointment. Creation must revalidate entitlement in the database;
the proxy and UI cannot be the only enforcement boundary.

## Security and transaction boundary

- Frontend state and hidden/disabled buttons are not enforcement.
- `localStorage` and legacy `UserProfile.planType` / `isPro` are not authority.
- Owners and barbers cannot forge or self-assign entitlement.
- A client-supplied tenant/barbershop ID selects no authority by itself.
- Resolve identity and tenant through trusted authorization before evaluating access.
- Direct calls to operational RPCs must obey future enforcement, including SECURITY DEFINER paths.
- Direct table mutations must also be covered if their capability is restricted; protecting only HTTP endpoints or RPC consumers is insufficient.
- A write decision and mutation must avoid TOCTOU at the appropriate transactional boundary, including concurrent administrative commercial changes.
- Preserve all operational RBAC, RLS, ACLs and tenant isolation independently of commercial decisions.

040 adds only `private.resolve_tenant_entitlements(uuid)`, SECURITY INVOKER,
VOLATILE, with `search_path=pg_catalog`. PUBLIC, anon, authenticated and
service_role have no EXECUTE. No table grant, policy, public RPC or endpoint is
added. Trusted administration supplies a verified tenant; this private helper
does not resolve browser identity. A cached result cannot authorize a later write.

041 makes the administrative writer from 038 acquire the existing 027 tenant
advisory transaction lock before validation and UPSERT. This also serializes
the first subscription against appointment writers when no subscription row
exists (`unassigned`). Commit/rollback releases the lock naturally. The helper
requires READ COMMITTED; no global isolation configuration changes.

041 alone coordinated writes without enforcement. 042 evaluates 040 freshly
after all existing locks and operational checks in the creation transaction.
The decision instant is that final evaluation, not transaction start or commit.
Locks do not freeze time: a trial expiring while waiting is denied afterward.
Direct administrative commercial SQL must follow the same protocol. For batches,
acquire all tenant locks in sorted order before row locks; existing row-trigger
lock inversions can still produce aborted deadlocks. No new mutex is introduced.

## Bootstrap and protected access

Never use commercial gating to prevent Auth, callback, necessary onboarding,
tenant resolution, essential bootstrap, reading the owner's own commercial state,
or necessary support/history access. These paths retain their existing
authorization requirements; preserving them grants no new access to another role.

Do not encode commercial suspension in `profile.active` or `barbershop.active`.
Do not make the entire dashboard depend on a commercial resolver succeeding.

## Failure policy

For new public creation, capability IS NOT TRUE denies with internal P0001
`PUBLIC_APPOINTMENT_COMMERCIAL_UNAVAILABLE`, without commercial details.
Resolver/structural/DB errors propagate and abort creation; none becomes
`unassigned`. The unchanged proxy allowlist returns generic
`PUBLIC_BOOKING_UNAVAILABLE` (503, no-store). No blind retry or idempotency is
added. HTTP timeout is NOT proof of database rollback. Other operational paths
do not depend on this resolver; this is not a global failure policy.

## Rollout and next phases

Before restricting unassigned or existing tenants: inventory tenants, define
commercial conditions, communicate them, explicitly assign state, test the
policy, then roll out in a controlled and reversible manner. No automatic
backfill or restriction is part of this contract.

1. Commercial access policy documented.
2. 040 implements the private resolver; 041 coordinates commercial writes with agenda tenant locks.
3. 042 enforces only public booking creation inside the existing SQL transaction.
4. Internal new-demand enforcement and privilege hardening remain separate work.

Billing, checkout, payment providers, webhooks and cron remain separate work.
Do not modify 035/037/038/039 to collapse these responsibilities together.

## Plan capabilities (migration 082, prepared)

Migration 082 is prepared and not yet applied in production; production
remains on migrations 001-081 until a separate step with backup and explicit
approval. Before 082, the published code keeps the previous behaviour and
pauses new subscriptions or plan changes under the new price table without
touching the payment provider.

Once 082 is applied, plan capabilities are decided in the database and
mirrored in the UI, never only hidden in the frontend:

| Plan | Barbers | Loyalty stamps | Google Wallet | Google reviews |
| --- | ---: | --- | --- | --- |
| Essencial | 1-2 | No | No | No |
| Equipe | 3-5 | Yes | Yes | Yes |
| Rede | 6+ | Yes | Yes | Yes |
| Founding partner | No cap | Yes | Yes | Yes |

- The 14-day trial runs on Essencial without the paid capabilities above.
- Rede is contracted by contact, not self-serve; the plans screen and the
  API refuse self-serve subscription or plan change to Rede.
- Losing a capability (downgrade effective at renewal, trial, or Essencial)
  pauses new use without deleting data: stamp balances and history, saved
  Wallet passes and the stored Google reviews link are preserved, and the
  public booking page simply stops showing reviews outside the plan.
- An upgrade only releases capabilities after the paid plan is recorded;
  a scheduled downgrade keeps capabilities until its effective date.
- Founder pricing is offered only while the server-side
  `FOUNDER_OFFER_ENDS_AT` window is active, is locked in the contracted
  price snapshot, and is lost on cancellation.

## Remaining boundaries

- Internal writers remain outside commercial enforcement, without automatic persisted transitions.
- service_role still has privileged direct INSERT/ALL on appointments under the versioned baseline. No versioned production endpoint was found using direct INSERT. This administrative bypass is NOT the official public channel; 042 changes no grant and makes no universal INSERT-enforcement claim. Audit/reduction belongs to separate hardening.
- Reactivation of cancelled/no_show is classified as future internal new demand; 042 leaves update_owner_appointment unchanged.
- Plan capabilities are specified above for migration 082; any further feature limit needs its own approval.
- Define per-capability failures, transaction/concurrency behavior and any caching/invalidation contract.
- Approve tenant communication, assignment criteria and reversible rollout procedure.

Validation before enforcement must cover state/time boundaries, unassigned
compatibility, cross-tenant and direct-call attempts, concurrent state changes,
public information minimization, resolver failures, and preserved bootstrap,
history and financial completion. UI tests alone do not prove authorization.
