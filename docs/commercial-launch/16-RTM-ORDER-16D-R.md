# ORDER 16D-R — Requirements Traceability Matrix (final HEAD)

> F-AUDIT-04 deliverable. Rebuilt fresh from the FINAL HEAD of branch
> `order16d/independent-audit-remediation` (baseline main `3940e273` + the
> 16D-R remediation commits) — no row is justified by a reference to a prior
> report: every verification below names an artifact measured against THIS
> tree.
>
> **Register continuity note (transparency):** the prior RTM / risk register
> was an Evidence-V3 artifact; the execution environment was recycled between
> orders and the artifact is not reconstructable byte-for-byte. Its stale
> statuses therefore do NOT carry over — including `R-21 = BLOCKED`, which is
> here replaced by fresh per-requirement verification (see REQ-OPS-03: the
> runtime smoke evidence for the product page, the stale entry's subject,
> is PASS at HEAD). IDs that are verifiably anchored in-repo (R-11, RT15,
> RT16D-1/3/4, RT12D-1, F-PM-01, F-16D-R1..R3) keep their identity; the rest
> of the matrix is the current requirement set.

| ID | Requirement (source) | Verification at final HEAD | Evidence |
| --- | --- | --- | --- |
| REQ-DB-01 | FORCE ROW LEVEL SECURITY on every application table (ADR-16D D1) | Migration §1 loops every public table; owner obeys RLS | `20251229120000_order16dr_identity_plane/migration.sql`; CI 7/0 migration verify |
| REQ-DB-02 | Tenant context is DB-authoritative and non-forgeable (F-AUDIT-01; supersedes ADR-16D D2/D3) | 14/14 attack probes DENIED as the real `sanad_app` role (forged `*`, forged tenant labels, relation escape) | `f-audit-01-bypass-proof-AFTER.txt` (T1–T5, T6, T7, T7b, T7c) vs `...BEFORE.txt` (8 bypasses) |
| REQ-DB-03 | Fail-closed when no credential is bound (16D §8) | Unset context: 0 rows on tenant tables | probe AFTER T1 |
| REQ-DB-04 | Per-command policies: append-only AuditLog; platform-only EntityVersion; tenant-scoped AuditLog SELECT | Migration §2f/§2h; UPDATE/DELETE get no policy → refused | migration.sql; CI authplane+closure block |
| REQ-DB-05 | Auth/session plane: SECURITY DEFINER functions with INTERNAL identity checks (F-AUDIT-06) | self/change-password refuse foreign users; admin-create requires verified platform '*'; revoke_all self/tenant/'*'; session_counts tenant-filtered | probe AFTER T10 (NOT_AUTHORIZED), T11, T12 |
| REQ-DB-06 | Authenticator plane exclusivity: login hash lookup + session minting NOT executable by sanad_app | CI closure asserts has_function_privilege both ways | ci.yml `$authplane$` block |
| REQ-DB-07 | Number tables keep ZERO application privileges (RF-2 HARDENING §6) | CI N5 runtime probes re-run unchanged (insert/update/delete/read refusals + unauthorized allocation) | ci.yml N5 block |
| REQ-DB-08 | Public storefront plane bounded to ONE DB-validated ACTIVE storefront | `sanad_ctx_public_tenant()` (ACTIVE + storefrontEnabled); forged slug resolves NULL | migration.sql §1; E2E storefront suite |
| REQ-APP-01 | Session lifecycle exclusively via SECURITY DEFINER (RLS-04) | Session: zero sanad_app grants; mint via authenticator only; login flow uses it | session.ts / login route; CI authplane |
| REQ-APP-02 | passwordHash never readable by the application identity (RLS-01) | Column grant absent (probe T8 DENIED) + lookup EXECUTE revoked | probe AFTER T8; ci.yml |
| REQ-APP-03 | Guest writes to private tables routed through bounded definers | checkout customer dedupe, smart-request lead, quote share view | `sanad_store_customer_find_or_create` / `sanad_store_lead_create` / `sanad_store_quotation_payload` + routes |
| REQ-DEP-01 | Dependency audit: no unhandled critical/high (F-AUDIT-02) | Full audit JSON: 0 critical / 0 high / 0 moderate / 0 total after coordinated upgrades | `npm-audit-final.json` (vs `npm-audit-baseline.json` 3C/7H/4M) |
| REQ-DEP-02 | Upgrades compatibility-verified before adoption (F-AUDIT-02) | typecheck 0 errors, unit 91/91, production build exit 0 on PostgreSQL 17.12 lab | `build-log.txt`; unit run logs; CI green run |
| REQ-CI-01 | CI restricted identities + migration count 7/0 + privilege closure (F-PM-01 lineage) | Provisioning adds `sanad_authenticator`; closure revokes migrator membership + asserts authenticator exclusivity | ci.yml |
| REQ-OPS-01 | Runtime smoke asserts expected HTTP status and exits non-zero on mismatch (F-AUDIT-03) | Committed runner with per-route assertions incl. live product slug | `apps/web/scripts/smoke-runtime.mjs` + isolated-run log (REQ-OPS-03) |
| REQ-OPS-02 | F-AUDIT-03 root cause closed: product-page smoke probes the REAL route (`/store/<live slug>`) | Stale `/product/…` URL eliminated; catalog-resolved slug | smoke runner INFO/PASS lines |
| REQ-OPS-03 | Mandatory paths verified in the isolated runtime (post-fix) | Smoke run: all probes match expected statuses, exit 0 | `smoke-final.txt` (Evidence V4) |
| REQ-DOC-01 | ADR matches the shipped identity model (F-AUDIT-04) | ADR-16D + 16D-R amendment; superseded decisions marked | docs 15 + 15a |
| REQ-DOC-02 | RTM current and complete (F-AUDIT-04) | This matrix, rebuilt from HEAD | this file |
| REQ-DOC-03 | Risk register uses mandated statuses; no implicit owner acceptance (F-AUDIT-07) | Register rebuilt; ACCEPTED-BY-OWNER rows exist ONLY with explicit written approval (none present → none claimed) | doc 17 |
| LEG-R11 | App-layer-only tenancy (ORDER 16C surface R-11) | Superseded twice: 16D RLS + 16D-R credential-bound plane | ADR 15 §header + 15a |
| LEG-RT15/RT16D-1 | Forgeable tenant-context GUC (prior register) | REMEDIATED — the GUC is no longer trusted by any policy | probes BEFORE/AFTER + migration |
| LEG-RT16D-3 | EntityVersion context-presence-only scoping | REMEDIATED at DB layer (platform-'*' policy only) | migration §2h |
| LEG-RT16D-4 | AuditLog app-domain read | REMEDIATED (tenant-scoped SELECT); Message/EmailDelivery documented residual | migration §2f/§2g + doc 17 |
| LEG-RT12D-1 | Role self-ALTER settings (inherent PG capability) | DOCUMENTED — hygiene guardrails only, owner acceptance pending | doc 17 |
| LEG-F16D-R1..R3 | Prior remediations (open-request scope, CI migration count, npm audit round 1) | Verified still present at HEAD; extended by 16D-R commits | git log `fa491ec`/`3600d5f`/`e8e6a3c` → extended by the 16D-R series `5a58262` (identity plane) / `2415c2a` (deps) / `e6b0bd4` (smoke+RTM+register) / `483c393` (guest-definer id hardening) / `0c70f4c` (vitest session scope), merged as `0347057` |

**Traceability summary:** 26 tracked rows; each verification is a measured
artifact of the final HEAD (probe transcripts, audit JSON, CI blocks, committed
smoke runner, docs). No row claims a state without a matching artifact in
Evidence V4.
