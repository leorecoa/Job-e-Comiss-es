# Team invitations

The commercial app links a barber user to a professional only through explicit
invitation acceptance. Administrative service_role/database access is separate.

The owner uses Management > Team to issue an invitation for an active professional
and recipient email, then shares `/convite#token=...`. The recipient authenticates
as barber, confirms the email and explicitly accepts. `accept_team_invitation`
validates the invitation and updates the canonical profile atomically. The UI
reloads that profile before entering the barber dashboard.

Issue, copy/share, reissue and revoke remain available. The token leaves the
URL on capture and stays in memory, with a copy in the tab session
(sessionStorage, never localStorage or URL) so leaving, switching apps or
reloading resumes the invitation without reopening the link; the copy expires
with the invitation (48 hours) and is cleared on acceptance, on leaving the
invitation flow, or when the preview confirms the invitation is no longer
valid. Never log invitation URLs/tokens. The database stores only token
hashes. Direct authenticated profile mutations remain forbidden.

Migration 064 adds the invitation preview: before signing in or accepting,
the recipient sees which barbershop invited them, for which professional and
until when, through the narrow `preview_team_invitation` function. Only the
holder of the 256-bit token receives those three fields, and only while the
invitation is pending; invalid, expired, revoked or accepted tokens return
the same empty result, without enumeration. Before the migration is applied,
the screen simply shows no preview and the acceptance flow is unchanged.
Login and acceptance errors name the next step (check the recipient email,
retry, or ask the owner for a new invitation) without enumerating accounts.

Formal email delivery (send/resend) does not change the acceptance
flow: `POST /api/invitations/send-email` receives only the token and
reserves the send through the service-role RPC
`claim_invitation_email_send` (migration 062, owner of the same
barbershop only), which reads the recipient from the database and
enforces the send limit per invitation and per barbershop before the
Resend call when `RESEND_API_KEY`/`INVITATION_EMAIL_FROM` are
configured on the server. Without the migration or the provider it
returns 503 and the manual link keeps working; a reached limit
returns 429. See [onboarding.md](onboarding.md).

Migration 062 completes team invitation management: the owner lists
pending and expired invitations (revoke/reissue from the list), unlinks
a barber with an audit record without deleting appointments or
financial history, issuance is rate limited per barbershop and warns
when the email already belongs to an owner account or a linked barber,
acceptance reports a specific email-mismatch error only to a valid
pending token holder, and issuing or accepting is refused while the
subscription write entitlement is paused (revoking, unlinking and
listing remain available).

## Retirement rollout

Migration 034 retires the old unilateral email-linking function. Migrations
001-033 remain historical and immutable. Do not replay individual historical
function definitions over the current schema.

Deploy the frontend without the legacy action first; apply the reviewed 034
migration separately under the normal manual database rollout. Existing linked
profiles are unchanged. Old cached bundles fail closed if they call the retired
endpoint. Do not roll back to a frontend that requires it or silently restore the
unilateral linking function; prefer a forward fix preserving explicit acceptance.

Validate owner invitation management, recipient acceptance/profile refresh,
tenant isolation, profile write denial and absence of the retired RPC. Keep the
independent invitation concurrency scenarios. No migration is applied remotely
by the application or by this document.
