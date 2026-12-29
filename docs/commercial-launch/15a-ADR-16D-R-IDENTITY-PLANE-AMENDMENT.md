# ADR-16D-R AMENDMENT — DB-Authoritative Identity Plane (Credential-Bound Contexts)

> ORDER 16D-R (F-AUDIT-01 + F-AUDIT-06) amendment to
> `15-ADR-16D-DB-TENANT-RLS.md`. Supersedes ADR-16D **Decision 2** and
> **Decision 3** and closes the residuals RT16D-1, RT16D-3 (DB layer) and the
> AuditLog part of RT16D-4. Decision 1 (FORCE RLS), Decision 4 (SECURITY
> DEFINER auth plane), Decision 5 (per-command policies), Decision 6
> (restricted seeder) and Decision 7 (F-PM-01 restricted CI identities) stand,
> strengthened as described below.

## Trigger

Independent audit of Evidence V3 proved, by direct SQL execution AS the real
application role (probes T6/T7/T7b/T7c in
`f-audit-01-bypass-proof-BEFORE.txt`), that the 16D "label GUC" model was
bypassable: `set_config('app.tenant_id', '*', false)` as `sanad_app` granted
read across ALL tenants, write into ANY tenant, and cross-tenant relation
reads; the SECURITY DEFINER auth functions had NO internal identity checks
(T8b–T12: any password hash readable, sessions mintable for foreign users,
foreign password change, platform-admin creation, unauthenticated mass
revocation). Documenting the residual (RT16D-1) was not accepted as a
preventive-test success (audit mandate) — the identity model itself is now
changed.

## New decision (replaces ADR-16D Decision 2 + 3)

1. **Credentials, not labels.** The only GUCs the application may set are
   `app.session_id` (a Session row ID — zero `sanad_app` privileges on
   `Session`, rows minted exclusively by the SECURITY DEFINER auth plane) and
   `app.store_slug` (resolved DB-side by `sanad_ctx_public_tenant()` to ONE
   ACTIVE storefront tenant). A forged GUC value resolves only if it
   references a fact the database owns. `app.tenant_id` / `app.user_id` are
   no longer read by ANY policy (the '*' platform scope now derives from the
   verified session's user row inside the database, never from a label).

2. **DB-authoritative context functions** (SECURITY DEFINER, STABLE, owner
   `sanad_ledger_owner`, pinned `search_path`): `sanad_ctx_tenant()` →
   tenantId | '*' (platform role) | NULL; `sanad_ctx_user()`;
   `sanad_ctx_public_tenant()`. Every RLS policy keys on these. Unset /
   forged / expired / suspended contexts all resolve NULL → fail-closed.

3. **Command matrix** replaces the single ALL-policy per table: CATALOG
   (storefront-readable: session | '*' | slug plane), GUEST_COMMERCE
   (storefront reads + guest writes for cart/checkout/quote-request/wishlist/
   notification/store-event), PRIVATE (session plane + '*' only). Child
   tables keep parent-visibility isolation over the credential-bound parent.
   AuditLog SELECT is tenant-scoped (RT16D-4 closed); EntityVersion is
   platform-'*' only (RT16D-3 DB layer closed).

4. **Authenticator plane (F-AUDIT-06).** The login hash lookup
   (`sanad_auth_lookup_user_by_email`) and session minting
   (`sanad_auth_session_create`) are EXECUTE-granted ONLY to the provisioned
   `sanad_authenticator` login role and explicitly revoked from `sanad_app`
   — SQL injection as the application identity can neither read password
   hashes nor mint sessions. The guarded functions (`self_hash`,
   `change_password`, `admin_create_platform_user`, `session_revoke_all`,
   `session_counts`) carry INTERNAL identity checks resolved from the same
   session credential. After-fix probe: 14/14 DENIED
   (`f-audit-01-bypass-proof-AFTER.txt`).

5. **Slug-plane containment.** Guest surfaces that previously required direct
   DML on private tables moved behind SECURITY DEFINER helpers bounded to the
   DB-validated storefront: `sanad_store_customer_find_or_create`,
   `sanad_store_lead_create`, `sanad_store_quotation_payload` +
   `sanad_store_quotation_mark_viewed` (share token is the authorization).

## Alternatives reconsidered

- **Per-tenant DB roles** (ADR-16D §Alternatives): still rejected for the
  recorded reasons (runtime CREATEROLE forbidden, secrets surface, equivalent
  residual at higher cost).
- **pgcrypto server-side credential verification**: still rejected — scrypt
  hashes are application-format; the authenticator-plane split achieves the
  F-AUDIT-06 goal (no hash ever returned to the application identity)
  without a hash-format migration.
- **Per-request `SET LOCAL` transactions**: still rejected (424 call sites);
  per-scope client pools retained, now keyed by session token / slug instead
  of a tenant label.

## Consequences / residuals (16D-R)

- RT16D-R-1: possession of another tenant's ACTIVE session token remains a
  bearer credential by definition (session-hijack class — out of DB-layer
  scope; absolute TTL + user/tenant ACTIVE checks enforced DB-side, idle
  window enforced app-side by `sanad_auth_session_lookup`).
- RT16D-R-2: the slug plane can read its own tenant's guest-commerce rows
  (equivalent to the 16D behavior — a within-tenant plane-separation note,
  NOT a cross-tenant bypass; private business tables stay session-only).
- RT16D-R-3: Message / EmailDelivery keep app-domain SELECT/UPDATE (no
  tenantId; INSERT..RETURNING visibility) — platform-plane residual, owner
  acceptance pending.
- RT16D-R-4: password verification stays app-side (scrypt); the authenticator
  plane is the only hash reader, and the hash never leaves the database to
  the application identity — but the app process host holds the
  authenticator credential (env), same trust boundary as DATABASE_URL.
- Pool hygiene: pools are bounded per scope client (base max 8, scope max 4,
  authenticator max 4, statement_timeout 30s, connect_timeout 5s) and all
  pools are closed on SIGTERM/SIGINT (Prisma 7 driver adapters + explicit
  `pool.end()`).
