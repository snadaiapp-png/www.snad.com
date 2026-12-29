# ADR-16D — DB-Layer Tenant Isolation (RLS) & Restricted Identity Plane

> ORDER 16D §10 / §8 (RLS-01..07) implementation decision record.
> Supersedes the §7 trust model of `docs/rf2/ARCHITECTURE-DECISION-RECORD.md`
> ("app-layer tenancy only"), which ORDER 16C registered as decision surface
> R-11 and ORDER 16D mandated as a tenant-scoped RLS change.

## Context

- One application database identity (`sanad_app`) — unchanged (ADR §7).
- The RF-2 baseline enforced tenancy only in application routes
  (`requireTenantUser`); PostgreSQL RLS was deny-by-default aimed at Supabase
  PostgREST roles, and the application connected as table owner, bypassing RLS.
- ORDER 16D prohibits owner-bypass, demands tenant-scoped policies with
  identity derived from a trusted source, fail-closed behavior, role
  separation, and forbids forgeable session variables as the SOLE identity
  proof.

## Decision

1. **FORCE ROW LEVEL SECURITY on every application table** — the table owner
   obeys RLS. The RF-2 allocator and the new auth/session functions keep
   working because they are SECURITY DEFINER functions owned by the NOLOGIN
   `sanad_ledger_owner`, which now carries explicit owner-plane policies on
   exactly the tables those functions touch.

2. **Scope travels per client, not per forgeable session variable alone.**
   The application creates one pooled Prisma client per scope, carrying the
   scope in the connection string `options=-c app.tenant_id=<scope>` (verified
   end-to-end against PostgreSQL 17.12 in the ORDER 16D lab). Scopes:
   `<tenantId>` (tenant user or validated ACTIVE storefront), `*` (protected
   platform administration), unset (unauthenticated surfaces — denied for all
   tenant-scoped tables). `current_setting('app.tenant_id', true)` returns
   NULL when unset → policies fail-closed.

3. **Layered identity (ORDER 16D §10 compliance).** The DB GUC is NOT the sole
   identity proof: it is containment layer #2, set exclusively by server code
   from the verified session (`requireTenantUser`, `resolveStoreTenantId`) or
   from a validated ACTIVE-tenant lookup (`sanad_tenant_public_by_slug`) —
   never from a client-supplied field. Layer #1 remains the app-layer session
   derivation and permission model, unchanged. A SQL-capable attacker that
   could execute `SET app.tenant_id` (e.g. via SQLi) is bounded by: Prisma
   parameterization everywhere, zero user-concatenated SQL, no raw-SQL routes
   that accept user text — and this residual is REGISTERED (RT16D-1).

4. **Auth/session plane moved behind SECURITY DEFINER functions** (owned by
   `sanad_ledger_owner`, pinned `search_path`, EXECUTE granted to `sanad_app`
   only, PUBLIC revoked): credential lookup (the only path that may return a
   password hash), self hash accessor, password change, tenant+owner
   registration, platform-user factory (role allowlist enforced in the DB),
   session create/lookup/revoke/revoke-all/purge/counts. `sanad_app` holds
   ZERO direct privileges on `Session` (RLS-04) and no SELECT/UPDATE on
   `passwordHash` (RLS-01) — column-level grants implement the rest.

5. **Per-command policies.** Tenant-scoped business tables: single ALL-policy
   keyed on the scope (full CRUD inside the tenant — legitimate operations
   must pass). AuditLog: FOR SELECT + FOR INSERT only → UPDATE/DELETE are
   refused (append-only audit integrity). Public-reference tables: SELECT
   always, writes only under `*` (RLS-02/RLS-06). Child tables without
   tenantId (OrderItem, QuotationItem, TicketReply, ProductImage/Video,
   ProductRelation, CollectionItem): isolated through parent-row visibility
   (EXISTS on the parent — the parent's own policy applies inside the
   subquery). Number tables: unchanged RF-2 §6 zero-privilege state.

6. **CI/lab seeder** (`sanad_seeder`, LOGIN, synthetic credentials, no
   elevated attributes): explicit permissive policies on all tables so the
   guarded demo seed runs INSIDE the RLS regime instead of relying on a
   superuser bypass.

7. **F-PM-01 (CI runtime identity gap) remediation.** `ci.yml` now runs:
   seed data as `sanad_seeder`, unit tests and the production prerender as
   `sanad_app` with an explicitly declared scope, ledger backfill as Test
   Administration (ADR D7 — an administration operation), and migrations as
   Test Administration (ADR §7: the RF-2 grant model executes
   schema-owner-privileged GRANT statements). No operational step uses the
   admin identity any more.

## Alternatives considered and rejected

- **Per-tenant database roles** (RLS keyed on `current_user` — strongest
  against GUC forgery): rejected because new-tenant registration would need
  runtime role creation (the application identity must NOT hold CREATEROLE,
  per ORDER 16D), breaking self-service registration; credentials per tenant
  add a secrets-management surface; and a compromised app process could
  connect as any tenant role anyway — equivalent residual, higher cost.
- **Per-request interactive transactions with `SET LOCAL`** (GUC scoped to one
  transaction): rejected — requires wrapping every one of 424 call sites and
  restructuring 24 engine libraries; the same containment strength is
  achieved by per-scope clients with none of the churn.
- **pgcrypto server-side credential verification**: rejected — existing
  scrypt hashes are application-format; migrating hashes is out of scope.

## Consequences / residuals

- RT16D-1 (recorded): `app.tenant_id` is settable by any SQL-executing context;
  containment is layered (see Decision 3).
- RT12D-1 (recorded): a role may ALTER its own role settings (inherent PG
  capability); `statement_timeout`/`idle_in_transaction_session_timeout` are
  hygiene guardrails, not a security boundary.
- RT16D-3 (recorded): `EntityVersion` rows link to entities by string ids;
  DB-layer scoping is context-presence only; correctness relies on the
  app-layer entity-tenant filter (unchanged).
- RT16D-4 (recorded): the application trust domain can read all AuditLog /
  Message / EmailDelivery rows (needed for INSERT..RETURNING visibility);
  tenant-boundary exposure is unchanged (these tables are platform-domain or
  tenant-filtered at the app layer), and UPDATE/DELETE on AuditLog remain
  refused.
- Connection pools are bounded per scope client (RLS-03): `connection_limit=8`,
  `pool_timeout=15s`, `connect_timeout=5s`, plus role-level
  `statement_timeout=30s` and `idle_in_transaction_session_timeout=15s`;
  all pooled clients disconnect on SIGTERM/SIGINT in the production runtime.
